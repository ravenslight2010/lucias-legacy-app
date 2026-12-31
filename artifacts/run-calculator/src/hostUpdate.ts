// Client for in-app updates of a self-hosted server. This is separate from the
// PWA update, which refreshes the app on one device.
export type HostUpdatePhase =
  | "idle" | "requested" | "waiting" | "running" | "succeeded" | "failed" | "skipped";

export type HostUpdateDetails = {
  supported: true;
  installedSha: string | null;
  latestSha: string | null;
  checks: "passed" | "failed" | "pending" | "unknown";
  updateAvailable: boolean;
  runRunning: boolean;
  status: { state: HostUpdatePhase; at: string | null; detail: string | null };
};

export function isHostUpdateInProgress(state: HostUpdatePhase): boolean {
  return state === "requested" || state === "waiting" || state === "running";
}

async function getJson(url: string): Promise<Record<string, unknown> | null> {
  const response = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!response.ok) return null;
  return await response.json() as Record<string, unknown>;
}

/** null when this person or this server cannot update from the app. */
export async function fetchHostUpdateDetails(): Promise<HostUpdateDetails | null> {
  const body = await getJson("/api/host-update");
  return body?.supported === true && typeof body.status === "object" ? body as HostUpdateDetails : null;
}

export async function fetchHostUpdateState(): Promise<{ supported: boolean; state: HostUpdatePhase } | null> {
  const body = await getJson("/api/host-update/state");
  return body && typeof body.supported === "boolean"
    ? body as { supported: boolean; state: HostUpdatePhase }
    : null;
}

export type StartHostUpdateResult =
  | { started: true }
  | { started: false; error: string; needsApproval?: { sha: string; checks: string } };

export async function startHostUpdate(approvedSha?: string): Promise<StartHostUpdateResult> {
  const response = await fetch("/api/host-update/start", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(approvedSha ? { approvedSha } : {}),
  });
  if (response.ok) return { started: true };
  const body = await response.json().catch(() => ({})) as {
    error?: string; needsApproval?: boolean; latestSha?: string; checks?: string;
  };
  return {
    started: false,
    error: body.error ?? "Could not start the server update.",
    ...(body.needsApproval && body.latestSha
      ? { needsApproval: { sha: body.latestSha, checks: body.checks ?? "unknown" } }
      : {}),
  };
}
