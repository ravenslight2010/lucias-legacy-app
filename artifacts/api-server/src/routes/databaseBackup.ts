import express, { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import { eq } from "drizzle-orm";
import { auditLogsTable, db, usersTable } from "@workspace/db";
import { requireCapability, requireLiveScope, requireManagerRole } from "../middlewares/requireCapability";
import { rateLimit } from "../middlewares/rateLimit";
import { PostgresRateLimitStore } from "../middlewares/rateLimitStore";
import { verifyPassword } from "../lib/auth";
import { isRestoring, restoreFromArchive, restoreGeneration, withBackupFile } from "../lib/databaseBackup";
import { liveRunIsRunning } from "../lib/hostUpdate";
import { seedRoles } from "../lib/roles";

const MIN_PASSPHRASE = 16;
const MAX_SECRET_LENGTH = 1024;
const MAX_ENCODED_SECRET_LENGTH = 8192;
const BACKUP_RATE_WINDOW_MS = 15 * 60_000;
export const databaseBackupRateLimit = rateLimit({
  windowMs: BACKUP_RATE_WINDOW_MS,
  max: 5,
  keyGenerator: (req) => `database-backup:${req.userId ?? req.ip ?? "unknown"}`,
  store: process.env.NODE_ENV === "production"
    ? new PostgresRateLimitStore(BACKUP_RATE_WINDOW_MS)
    : undefined,
});

/** Mounted before sign-in: tells every device about a restore, and holds other requests during one. */
export const databaseRestoreGate: IRouter = Router();
let lastGeneration = 0;
databaseRestoreGate.get("/database-backup/state", async (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isRestoring()) lastGeneration = await restoreGeneration().catch(() => lastGeneration);
  res.json({ restoring: isRestoring(), generation: lastGeneration });
});
databaseRestoreGate.use((_req: Request, res: Response, next: NextFunction) => {
  if (!isRestoring()) return next();
  res.status(503).json({ error: "The server is restoring a backup. Try again in a minute." });
});

const router: IRouter = Router();

// By role too: a temporary Supervisor PIN unlock must not reach the whole database.
const managerOnly = [requireLiveScope, requireCapability("manage-staff"), requireManagerRole];

function header(req: Request, name: string): string {
  const encoded = req.get(name) ?? "";
  if (
    encoded.length > MAX_ENCODED_SECRET_LENGTH
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/u.test(encoded)
  ) return "";
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.toString("base64") !== encoded) return "";
  try {
    const value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return value.length <= MAX_SECRET_LENGTH ? value : "";
  } catch {
    return "";
  }
}

async function audit(req: Request, action: string): Promise<void> {
  await db.insert(auditLogsTable).values({
    scope: "live", actor: req.userId!, action, resource: "database", changes: {},
  });
}

router.get("/database-backup", ...managerOnly, (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ supported: true });
});

router.post("/database-backup/download", ...managerOnly, databaseBackupRateLimit, async (req: Request, res: Response) => {
  const passphrase: unknown = (req.body as { passphrase?: unknown } | undefined)?.passphrase;
  if (
    typeof passphrase !== "string"
    || passphrase.length < MIN_PASSPHRASE
    || passphrase.length > MAX_SECRET_LENGTH
  ) {
    res.status(400).json({
      error: `Use a passphrase between ${MIN_PASSPHRASE} and ${MAX_SECRET_LENGTH} characters`,
    });
    return;
  }
  try {
    await withBackupFile(passphrase, async (file) => {
      await audit(req, "database_backup_downloaded");
      res.setHeader("Cache-Control", "no-store");
      await new Promise<void>((resolve, reject) => {
        const stamp = new Date().toISOString().replace(/[:.]/g, "-");
        res.download(file, `lucia-${stamp}.pgdump.enc`, (error) => (error ? reject(error) : resolve()));
      });
    });
  } catch (err) {
    req.log.error({ err }, "database backup failed");
    if (!res.headersSent) res.status(500).json({ error: "The backup could not be created" });
  }
});

router.post(
  "/database-backup/restore",
  ...managerOnly,
  databaseBackupRateLimit,
  express.raw({ type: "application/octet-stream", limit: "256mb" }),
  async (req: Request, res: Response) => {
    try {
      const [user] = await db.select({ passwordHash: usersTable.passwordHash }).from(usersTable)
        .where(eq(usersTable.id, req.userId!));
      if (!user || !verifyPassword(header(req, "x-account-password"), user.passwordHash)) {
        res.status(403).json({ error: "Your account password is not correct" });
        return;
      }
      if (req.get("x-restore-confirm") !== "RESTORE" || !Buffer.isBuffer(req.body) || req.body.length === 0) {
        res.status(400).json({ error: "Choose a backup file and type RESTORE to confirm" });
        return;
      }
      if (await liveRunIsRunning()) {
        res.status(409).json({ error: "A run is running. Pause or end it, then restore." });
        return;
      }
      const failure = await restoreFromArchive(req.body, header(req, "x-backup-passphrase"));
      if (failure) {
        res.status(409).json({ error: failure });
        return;
      }
    } catch (err) {
      req.log.error({ err }, "database restore failed");
      res.status(500).json({ error: "The restore failed" });
      return;
    }
    // The data is already restored; problems here must not report failure.
    await seedRoles().then(() => audit(req, "database_restored"))
      .catch((err) => req.log.error({ err }, "post-restore bookkeeping failed"));
    res.json({ restored: true });
  },
);

export default router;
