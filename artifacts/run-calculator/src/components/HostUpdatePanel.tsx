import { useCallback, useEffect, useState } from "react";
import {
  fetchHostUpdateDetails,
  isHostUpdateInProgress,
  startHostUpdate,
  type HostUpdateDetails,
} from "../hostUpdate";

const button =
  "min-h-[48px] rounded-md border border-border px-3 text-sm font-medium hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const primary =
  "min-h-[48px] rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

const checkText: Record<string, string> = {
  failed: "failed its automated checks",
  pending: "has not finished its automated checks",
  unknown: "has no automated check result",
};

const short = (sha: string | null) => (sha ? sha.slice(0, 7) : "unknown");

function when(at: string | null): string {
  const time = at ? new Date(at) : null;
  return time && !Number.isNaN(time.getTime())
    ? time.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : "";
}

function statusText(details: HostUpdateDetails): string {
  const { state, at, detail } = details.status;
  const time = when(at);
  switch (state) {
    case "requested":
      return "Starting the server update.";
    case "waiting":
      return "The update is waiting for the running run. It starts when the run is paused or ended.";
    case "running":
      return "The server is updating. It will restart, and this device reconnects on its own.";
    case "succeeded":
      return `Last server update succeeded${time ? ` (${time})` : ""}.`;
    case "failed":
      return `Last server update failed${time ? ` (${time})` : ""}. ${detail ?? ""}`.trim();
    case "skipped":
      return `Last server update was skipped${time ? ` (${time})` : ""}. ${detail ?? ""}`.trim();
    default:
      return "The server also checks for updates every night at 3:00 AM.";
  }
}

/** Supervisor and manager controls for updating a self-hosted server. */
export function HostUpdatePanel() {
  const [details, setDetails] = useState<HostUpdateDetails | null>(null);
  const [confirm, setConfirm] = useState<null | { sha?: string; checks?: string }>(null);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    try {
      const next = await fetchHostUpdateDetails();
      setDetails(next);
    } catch {
      // Keep the last answer: the server is unreachable while it restarts.
    }
  }, []);

  const inProgress = details ? isHostUpdateInProgress(details.status.state) : false;
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), inProgress ? 5_000 : 30_000);
    return () => window.clearInterval(timer);
  }, [load, inProgress]);

  if (!details) return null;

  const start = async (approvedSha?: string) => {
    setSending(true);
    setError("");
    try {
      const result = await startHostUpdate(approvedSha);
      if (result.started) setConfirm(null);
      else if (result.needsApproval) setConfirm(result.needsApproval);
      else {
        setConfirm(null);
        setError(result.error);
      }
    } catch {
      setError("Could not reach the server.");
    }
    await load();
    setSending(false);
  };

  const unchecked = details.checks !== "passed";

  return (
    <section className="space-y-2 border-t border-border/70 pt-3 text-sm" data-testid="host-update-panel">
      <h3 className="font-semibold">Server</h3>
      <p className="text-xs text-muted-foreground">
        Installed <span className="font-mono">{short(details.installedSha)}</span>
        {details.latestSha
          ? details.updateAvailable
            ? <> · newer version <span className="font-mono">{short(details.latestSha)}</span></>
            : " · up to date"
          : " · could not check GitHub"}
      </p>
      <p role="status" aria-live="polite" data-testid="host-update-status">{statusText(details)}</p>
      {details.updateAvailable && unchecked && !inProgress && !confirm && (
        <p className="text-amber-700 dark:text-amber-300">
          The newer version {checkText[details.checks]}, so the nightly update will not install it.
        </p>
      )}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      {confirm ? (
        <div className="space-y-2 rounded-md border border-amber-500/60 p-3">
          <p>
            {confirm.sha
              ? `Warning: this version ${checkText[confirm.checks ?? "unknown"] ?? checkText.unknown}. It may not work correctly. Update anyway?`
              : "The server will restart and everyone is disconnected for a few minutes."}
            {details.runRunning ? " A run is running, so the update waits until it is paused or ended." : ""}
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:justify-end">
            <button type="button" className={button} onClick={() => setConfirm(null)}>Cancel</button>
            <button
              type="button"
              className={primary}
              disabled={sending}
              onClick={() => void start(confirm.sha)}
              data-testid="button-confirm-server-update"
            >
              {confirm.sha ? "Proceed" : "Update server"}
            </button>
          </div>
        </div>
      ) : (
        details.updateAvailable && !inProgress && (
          <div className="flex justify-end">
            <button
              type="button"
              className={primary}
              onClick={() => {
                setError("");
                setConfirm(unchecked ? { sha: details.latestSha!, checks: details.checks } : {});
              }}
              data-testid="button-update-server"
            >
              Update server
            </button>
          </div>
        )
      )}
    </section>
  );
}
