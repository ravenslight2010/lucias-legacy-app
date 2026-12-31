// In-app "Update server" support for a self-hosted Windows install.
//
// The API never updates itself. It asks Windows to run the existing
// LuciaLegacyHostUpdate task (scripts/legacy/update-host.ps1), which runs
// outside the app and so survives the restart. The two sides share three small
// files under <install root>\config:
//   run-state.json      written here: is a production run running right now?
//   update-request.json written here: a manual request, and any approved version
//   update-status.json  written by the updater: what it is doing
// Outside a self-hosted install LUCIA_HOST_INSTALL_ROOT is unset and the whole
// feature reports itself unsupported.
import { execFile } from "node:child_process";
import { readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import { dailySyncTable, db } from "@workspace/db";
import { facilityDate } from "./facilityTime";
import { logger } from "./logger";

const REPOSITORY = "ravenslight2010/lucias-legacy-app";
export const READINESS_CHECK = "Legacy automated readiness result";
const UPDATE_TASK = "LuciaLegacyHostUpdate";

export type CheckResult = "passed" | "failed" | "pending" | "unknown";
export type UpdatePhase =
  | "idle" | "requested" | "waiting" | "running" | "succeeded" | "failed" | "skipped";
export type UpdateStatus = { state: UpdatePhase; at: string | null; sha: string | null; detail: string | null };
export type RemoteVersion = { sha: string; checks: CheckResult };

export function hostInstallRoot(): string | null {
  return process.env.LUCIA_HOST_INSTALL_ROOT?.trim() || null;
}

const configFile = (root: string, name: string) => path.join(root, "config", name);

/** A run is running when it has started and is neither paused nor ended. */
export function hasRunningRun(data: unknown): boolean {
  const runs = (data as { dayState?: { runs?: unknown } } | null | undefined)?.dayState?.runs;
  if (!Array.isArray(runs)) return false;
  return runs.some((run) => {
    const meta = (run ?? {}) as Record<string, unknown>;
    return Number(meta.startedAt) > 0 && !(Number(meta.pausedAt) > 0) && !(Number(meta.endedAt) > 0);
  });
}

export async function liveRunIsRunning(): Promise<boolean> {
  const [day] = await db.select({ data: dailySyncTable.data }).from(dailySyncTable)
    .where(and(eq(dailySyncTable.date, facilityDate()), eq(dailySyncTable.scope, "live")))
    .limit(1);
  return hasRunningRun(day?.data);
}

// Write-then-rename so the updater never reads a half-written file.
async function writeJson(file: string, value: unknown): Promise<void> {
  const temporary = `${file}.tmp`;
  await writeFile(temporary, JSON.stringify(value), "utf8");
  await rename(temporary, file);
}

async function readJson(file: string): Promise<Record<string, unknown> | null> {
  try {
    const value: unknown = JSON.parse((await readFile(file, "utf8")).replace(/^\uFEFF/, ""));
    return value && typeof value === "object" ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export async function writeRunState(root: string, isRunning = liveRunIsRunning): Promise<void> {
  // null means "could not tell"; the updater waits rather than guessing.
  let running: boolean | null = null;
  try {
    running = await isRunning();
  } catch (err) {
    logger.warn({ err }, "Could not read run state for the host updater");
  }
  await writeJson(configFile(root, "run-state.json"), { running, at: new Date().toISOString() });
}

export function startRunStateReporter(intervalMs = 10_000): () => void {
  const root = hostInstallRoot();
  if (!root) return () => {};
  const report = () => {
    writeRunState(root).catch((err) => logger.warn({ err }, "Could not write run state for the host updater"));
  };
  report();
  const timer = setInterval(report, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}

// How long each in-progress state stays believable without a fresh stamp. The
// updater restamps "waiting" every 30 seconds; an install can take much longer.
const STALE_AFTER_MS: Partial<Record<UpdatePhase, number>> = {
  requested: 5 * 60_000,
  waiting: 5 * 60_000,
  running: 3 * 60 * 60_000,
};

export async function readUpdateStatus(root: string, now = Date.now()): Promise<UpdateStatus> {
  const raw = await readJson(configFile(root, "update-status.json"));
  const phases: UpdatePhase[] = ["requested", "waiting", "running", "succeeded", "failed", "skipped"];
  if (!raw || !phases.includes(raw.state as UpdatePhase)) return { state: "idle", at: null, sha: null, detail: null };
  const state = raw.state as UpdatePhase;
  const at = typeof raw.at === "string" ? raw.at : null;
  const status = {
    state, at,
    sha: typeof raw.sha === "string" && raw.sha ? raw.sha : null,
    detail: typeof raw.detail === "string" && raw.detail ? raw.detail : null,
  };
  const staleAfter = STALE_AFTER_MS[state];
  if (staleAfter && !(now - Date.parse(at ?? "") < staleAfter)) {
    return { ...status, state: "failed", detail: "The updater stopped without reporting a result." };
  }
  return status;
}

export async function installedSha(root: string): Promise<string | null> {
  try {
    const sha = (await readFile(configFile(root, "source-sha.txt"), "utf8")).replace(/^\uFEFF/, "").trim().toLowerCase();
    return /^[0-9a-f]{40}$/.test(sha) ? sha : null;
  } catch {
    return null;
  }
}

async function github(pathname: string): Promise<Record<string, unknown>> {
  const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/${pathname}`, {
    headers: { "User-Agent": "lucia-legacy-host", Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new Error(`GitHub returned ${response.status}`);
  return await response.json() as Record<string, unknown>;
}

export function checkResult(runs: unknown): CheckResult {
  if (!Array.isArray(runs) || runs.length === 0) return "unknown";
  const latest = [...runs].sort((a, b) => Number(b?.id) - Number(a?.id))[0] as Record<string, unknown>;
  if (latest.status !== "completed") return "pending";
  return latest.conclusion === "success" ? "passed" : "failed";
}

let cachedRemote: { at: number; value: RemoteVersion } | null = null;

/** Latest main and whether it passed checks. Cached: anonymous GitHub is 60 requests an hour. */
export async function latestVersion(now = Date.now()): Promise<RemoteVersion | null> {
  if (cachedRemote && now - cachedRemote.at < 5 * 60_000) return cachedRemote.value;
  try {
    const sha = String((await github("commits/main")).sha ?? "").toLowerCase();
    if (!/^[0-9a-f]{40}$/.test(sha)) return null;
    let checks: CheckResult = "unknown";
    try {
      const result = await github(`commits/${sha}/check-runs?check_name=${encodeURIComponent(READINESS_CHECK)}`);
      checks = checkResult(result.check_runs);
    } catch (err) {
      logger.warn({ err }, "Could not read GitHub check results");
    }
    const value = { sha, checks };
    if (checks !== "unknown") cachedRemote = { at: now, value };
    return value;
  } catch (err) {
    logger.warn({ err }, "Could not read the latest version from GitHub");
    return null;
  }
}

export function resetRemoteVersionCache(): void {
  cachedRemote = null;
}

export async function startHostUpdate(
  root: string,
  request: { requestedBy: string; approvedSha: string | null },
): Promise<void> {
  const at = new Date().toISOString();
  await writeJson(configFile(root, "update-request.json"), { ...request, requestedAt: at });
  const current = await readUpdateStatus(root);
  // An updater that is already waiting or installing picks up the new request;
  // Windows ignores a second start of the same task.
  if (current.state !== "waiting" && current.state !== "running") {
    await writeJson(configFile(root, "update-status.json"), { state: "requested", at, sha: null, detail: null });
  }
  try {
    await new Promise<void>((resolve, reject) => {
      execFile("schtasks.exe", ["/Run", "/TN", UPDATE_TASK], { windowsHide: true, timeout: 20_000 },
        (error) => (error ? reject(error) : resolve()));
    });
  } catch (err) {
    await writeJson(configFile(root, "update-status.json"), {
      state: "failed", at: new Date().toISOString(), sha: null, detail: "Windows could not start the updater.",
    });
    throw err;
  }
}
