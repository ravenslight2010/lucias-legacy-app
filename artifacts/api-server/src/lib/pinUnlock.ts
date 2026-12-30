// Temporary supervisor permissions granted by the shared facility PIN.
// The unlock is a short-lived signed cookie tied to the signed-in user, the
// scope and the current PIN, so changing the PIN ends every unlock.
import type { Request, Response } from "express";
import { createHmac, timingSafeEqual } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, auditLogsTable, supervisorPinSettingsTable } from "@workspace/db";
import { currentScope } from "./requestScope";
import { getRole, type Capability } from "./roles";

export const UNLOCK_COOKIE = "rc_supervisor_unlock";
// The client ends the unlock after five idle minutes and renews at most once a
// minute, so the cookie carries one extra minute of slack.
export const UNLOCK_TTL_MS = 6 * 60_000;
// Account administration stays with real accounts: a shared PIN must not be a
// way to reset somebody else's password.
const NEVER_BY_PIN: readonly Capability[] = ["approve-password-resets"];

export async function loadSupervisorPin(): Promise<string> {
  const scope = currentScope();
  const select = () => db.select().from(supervisorPinSettingsTable)
    .where(eq(supervisorPinSettingsTable.scope, scope));
  const [row] = await select();
  if (row) return row.pin;
  const [created] = await db
    .insert(supervisorPinSettingsTable)
    .values({ id: scope === "sandbox" ? 2 : 1, scope })
    .onConflictDoNothing({ target: supervisorPinSettingsTable.scope })
    .returning();
  if (created) return created.pin;
  const [existing] = await select();
  if (!existing) throw new Error("PIN configuration unavailable");
  return existing.pin;
}

function sign(payload: string, pin: string): Buffer {
  const secret = process.env.AUTH_TOKEN_SECRET || process.env.SESSION_SECRET;
  if (!secret) throw new Error("Missing AUTH_TOKEN_SECRET (or SESSION_SECRET)");
  return createHmac("sha256", secret).update(`pin-unlock|${payload}|${pin}`).digest();
}

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "strict" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
});

export function issueUnlock(res: Response, userId: string, pin: string): void {
  const payload = Buffer.from(JSON.stringify({ sub: userId, scope: currentScope(), exp: Date.now() + UNLOCK_TTL_MS }))
    .toString("base64url");
  res.cookie(UNLOCK_COOKIE, `${payload}.${sign(payload, pin).toString("base64url")}`, {
    ...cookieOptions(), maxAge: UNLOCK_TTL_MS,
  });
}

export function clearUnlock(res: Response): void {
  res.clearCookie(UNLOCK_COOKIE, cookieOptions());
}

export async function isUnlocked(req: Request): Promise<boolean> {
  const value = (req.cookies as Record<string, string> | undefined)?.[UNLOCK_COOKIE];
  if (!value || !req.userId) return false;
  const [payload, signature] = value.split(".");
  if (!payload || !signature) return false;
  const pin = await loadSupervisorPin();
  if (!pin) return false;
  const expected = sign(payload, pin);
  const given = Buffer.from(signature, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return false;
  try {
    const claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Record<string, unknown>;
    return claim.sub === req.userId && claim.scope === currentScope()
      && typeof claim.exp === "number" && claim.exp > Date.now();
  } catch {
    return false;
  }
}

/** What the PIN adds: the supervisor role as currently configured. */
export async function pinCapabilities(): Promise<Capability[]> {
  const supervisor = await getRole("supervisor");
  return (supervisor?.capabilities ?? []).filter((capability) => !NEVER_BY_PIN.includes(capability));
}

export async function withPinCapabilities(req: Request, own: Capability[]): Promise<Capability[]> {
  if (!(await isUnlocked(req))) return own;
  return [...new Set([...own, ...(await pinCapabilities())])];
}

export async function auditPinUse(req: Request, action: "supervisor_pin_unlock" | "supervisor_pin_change", resource: string): Promise<void> {
  await db.insert(auditLogsTable).values({
    scope: currentScope(), actor: req.userId!, action, resource, changes: { outcome: "allowed" },
  });
}
