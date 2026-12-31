import { Router, type IRouter, type NextFunction, type Request, type Response } from "express";
import { auditLogsTable, db } from "@workspace/db";
import { requireCapability, requireLiveScope } from "../middlewares/requireCapability";
import {
  hostInstallRoot,
  installedSha,
  latestVersion,
  liveRunIsRunning,
  readUpdateStatus,
  startHostUpdate,
} from "../lib/hostUpdate";

const router: IRouter = Router();

/**
 * Updating the server is for supervisors and managers by role. The capability
 * gate alone would also admit a temporary Supervisor PIN unlock.
 */
function requireSupervisorRole(req: Request, res: Response, next: NextFunction): void {
  if (req.role !== "manager" && req.role !== "supervisor") {
    res.status(403).json({ error: "Only a supervisor or manager can update the server" });
    return;
  }
  next();
}

// Any signed-in device: enough to show "the server is updating".
router.get("/host-update/state", async (_req: Request, res: Response) => {
  res.setHeader("Cache-Control", "no-store");
  const root = hostInstallRoot();
  if (!root) {
    res.json({ supported: false, state: "idle", at: null });
    return;
  }
  const { state, at } = await readUpdateStatus(root);
  res.json({ supported: true, state, at });
});

router.get(
  "/host-update",
  requireLiveScope,
  requireCapability("edit-production-rules"),
  requireSupervisorRole,
  async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const root = hostInstallRoot();
    if (!root) {
      res.json({ supported: false });
      return;
    }
    try {
      const [installed, latest, status, runRunning] = await Promise.all([
        installedSha(root), latestVersion(), readUpdateStatus(root), liveRunIsRunning(),
      ]);
      res.json({
        supported: true,
        installedSha: installed,
        latestSha: latest?.sha ?? null,
        checks: latest?.checks ?? "unknown",
        updateAvailable: Boolean(latest && latest.sha !== installed),
        runRunning,
        status,
      });
    } catch (err) {
      req.log.error({ err }, "failed to read host update status");
      res.status(500).json({ error: "Could not read the server update status" });
    }
  },
);

router.post(
  "/host-update/start",
  requireLiveScope,
  requireCapability("edit-production-rules"),
  requireSupervisorRole,
  async (req: Request, res: Response) => {
    const root = hostInstallRoot();
    if (!root) {
      res.status(404).json({ error: "This server does not support in-app updates" });
      return;
    }
    const approved: unknown = (req.body as { approvedSha?: unknown } | undefined)?.approvedSha;
    try {
      const [installed, latest] = await Promise.all([installedSha(root), latestVersion()]);
      if (!latest) {
        res.status(503).json({ error: "Could not reach GitHub. Check the server's internet connection." });
        return;
      }
      if (latest.sha === installed) {
        res.status(409).json({ error: "The server is already up to date" });
        return;
      }
      // A version without passing checks needs an explicit approval of that exact version.
      if (latest.checks !== "passed" && approved !== latest.sha) {
        res.status(409).json({
          error: "This version has not passed its checks",
          needsApproval: true,
          checks: latest.checks,
          latestSha: latest.sha,
        });
        return;
      }
      await startHostUpdate(root, {
        requestedBy: req.userId!,
        approvedSha: latest.checks === "passed" ? null : latest.sha,
      });
      await db.insert(auditLogsTable).values({
        scope: "live", actor: req.userId!, action: "server_update_requested", resource: latest.sha,
        changes: { from: installed, checks: latest.checks },
      });
      res.status(202).json({ started: true });
    } catch (err) {
      req.log.error({ err }, "failed to start host update");
      res.status(500).json({ error: "Could not start the server update" });
    }
  },
);

export default router;
