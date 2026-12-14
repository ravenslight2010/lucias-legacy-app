import { AlertTriangle, CheckCircle2, ChevronDown, Clock3, Download, Loader2, RefreshCw, Wifi, WifiOff } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { formatWakeRecoveryDiagnostic, type SyncDiagnostic } from "../syncDiagnostics";
import { ATTENTION_STATE_CLASS, ATTENTION_STATE_LABEL, type AttentionState } from "../attentionStates";
import { loadPendingSyncIntent, type PendingSyncIntent } from "../syncPendingIntent";
import {
  discardOperationalIntent,
  flushOperationalIntentOutbox,
  OPERATIONAL_INTENT_OUTBOX_EVENT,
  operationalIntentStorageHealth,
  operationalIntentSummary,
  readOperationalIntentOutbox,
  readManualSectionRecoveries,
  retryOperationalIntent,
} from "../operationalIntentOutbox";
import { subscribeToManualSectionErrors } from "../manualSectionErrors";

function SavedRequest({ value }: { value: unknown }) {
  const [expanded, setExpanded] = useState(false);
  return <details className="mt-1" onToggle={(event) => setExpanded(event.currentTarget.open)}>
    <summary className="cursor-pointer underline">Review saved request</summary>
    {expanded && <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-[10px]">
      {JSON.stringify(value, null, 2)}
    </pre>}
  </details>;
}

export type SyncStatus =
  | "connected"
  | "pending"
  | "retrying"
  | "recovering"
  | "offline"
  | "confirmed"
  | "conflict"
  | "failed";

type Props = {
  status: SyncStatus;
  connected: boolean;
  date: string;
  lastAcknowledgedAt: number | null;
  pendingCount: number;
  failedCount: number;
  diagnostics: SyncDiagnostic[];
  pendingScope?: string;
  canViewConflicts: boolean;
  onRetry: () => void;
  onOpenConflicts: () => void;
  onExportDiagnostics: () => void;
};

const labels: Record<SyncStatus, string> = {
  connected: "Transport live",
  pending: "Edits pending",
  retrying: "Retrying",
  recovering: "Recovering",
  offline: "Offline",
  confirmed: "Confirmed",
  conflict: "Conflict review",
  failed: "Sync failed",
};

function time(at: number | null): string {
  return at ? new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : "Not yet";
}

export default function SyncStatusPopover(props: Props) {
  const [open, setOpen] = useState(false);
  const [snapshotRecovery, setSnapshotRecovery] = useState<PendingSyncIntent | null>(null);
  useLayoutEffect(() => {
    setSnapshotRecovery(open && props.pendingScope ? loadPendingSyncIntent(props.pendingScope, props.date) : null);
  }, [open, props.pendingScope, props.date, props.failedCount, props.pendingCount]);
  const [horizontalOffset, setHorizontalOffset] = useState(0);
  const [intentSummary, setIntentSummary] = useState(() => operationalIntentSummary());
  const [intents, setIntents] = useState(() => readOperationalIntentOutbox());
  const [manualRecoveries, setManualRecoveries] = useState(() => readManualSectionRecoveries());
  const [storageHealth, setStorageHealth] = useState(() => operationalIntentStorageHealth());
  const panelRef = useRef<HTMLDivElement>(null);
  const horizontalOffsetRef = useRef(0);
  const conflictCount = intentSummary.conflicted + intentSummary["review-required"];
  const status: SyncStatus = conflictCount > 0 ? "conflict" : props.status;
  const failed = status === "failed";
  const Icon = status === "failed" || status === "conflict"
    ? AlertTriangle
    : status === "offline"
      ? WifiOff
      : status === "pending" || status === "retrying" || status === "recovering"
        ? Loader2
        : status === "confirmed"
          ? CheckCircle2
          : status === "connected"
            ? Wifi
            : Clock3;
  const color = status === "failed" || status === "conflict"
    ? "text-red-400"
    : status === "offline" || status === "retrying" || status === "recovering" || status === "pending"
      ? "text-amber-400"
      : status === "confirmed"
        ? "text-emerald-400"
        : "text-muted-foreground";
  const attentionState: AttentionState =
    status === "failed" || status === "conflict"
      ? "blocker"
      : status === "offline" || status === "recovering" || status === "retrying" || status === "pending" || props.pendingCount > 0
        ? "review"
        : "info";
  const pendingAgeMs = snapshotRecovery?.createdAt === undefined
    ? null
    : Math.max(0, Date.now() - snapshotRecovery.createdAt);
  const statusMessage: Record<SyncStatus, string> = {
    connected: "The transport is live. This does not confirm that any local edit has been acknowledged.",
    pending: "Local edits are retained on this device and are not shared until the server acknowledges them.",
    retrying: "The server has not acknowledged the retained edit yet. The same work will be retried safely.",
    recovering: "The app is reconnecting and adopting server state. A successful read or live stream does not confirm a write.",
    offline: "The device is offline. Pending edits remain saved here for recovery when the connection returns.",
    confirmed: "The latest local write was acknowledged by the server. The timestamp below is the write acknowledgment, separate from connection status.",
    conflict: "A conflicting change is retained for review. The app did not automatically overwrite another device’s work.",
    failed: "The server has not acknowledged the latest edit. The local recovery copy is retained for retry.",
  };
  const latestCanonicalReceipt = intents
    .filter((intent) => intent.canonicalAdoptedAt)
    .sort((a, b) => (b.canonicalAdoptedAt ?? 0) - (a.canonicalAdoptedAt ?? 0))[0];

  useLayoutEffect(() => {
    if (!open) {
      horizontalOffsetRef.current = 0;
      setHorizontalOffset(0);
      return;
    }

    const clampToViewport = () => {
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      const viewportWidth = document.documentElement.clientWidth;
      const edgeMargin = 8;
      const baseLeft = rect.left - horizontalOffsetRef.current;
      const baseRight = rect.right - horizontalOffsetRef.current;
      const nextOffset =
        baseLeft < edgeMargin
          ? edgeMargin - baseLeft
          : baseRight > viewportWidth - edgeMargin
            ? viewportWidth - edgeMargin - baseRight
            : 0;
      if (nextOffset !== horizontalOffsetRef.current) {
        horizontalOffsetRef.current = nextOffset;
        setHorizontalOffset(nextOffset);
      }
    };

    clampToViewport();
    window.addEventListener("resize", clampToViewport);
    return () => window.removeEventListener("resize", clampToViewport);
  }, [open]);
  useLayoutEffect(() => {
    const refresh = () => {
      setIntentSummary(operationalIntentSummary());
      setIntents(readOperationalIntentOutbox());
      setManualRecoveries(readManualSectionRecoveries());
      setStorageHealth(operationalIntentStorageHealth());
    };
    window.addEventListener(OPERATIONAL_INTENT_OUTBOX_EVENT, refresh);
    // The custom event updates this tab; storage updates the other open tabs.
    window.addEventListener("storage", refresh);
    const unsubscribeManual = subscribeToManualSectionErrors(refresh);
    refresh();
    return () => {
      window.removeEventListener(OPERATIONAL_INTENT_OUTBOX_EVENT, refresh);
      window.removeEventListener("storage", refresh);
      unsubscribeManual();
    };
  }, [open]);
  const storageIssue =
    storageHealth.corruptRecords > 0 ||
    storageHealth.unavailableReads > 0 ||
    storageHealth.writeFailures > 0;

  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open}
        aria-label={`Sync status: ${labels[status]}`}
        data-testid="sync-status-button"
        title={props.connected ? `Transport connected · ${labels[status]}` : `Sync: ${labels[status]}`}
        className={`flex h-8 items-center gap-1 rounded-md px-1.5 text-[10px] font-semibold ${color} hover:bg-muted/60`}>
        <Icon className={`h-3.5 w-3.5 ${status === "pending" || status === "retrying" || status === "recovering" ? "animate-spin" : ""}`} />
        <span className="hidden sm:inline">{labels[status]}</span>
        {(props.pendingCount > 0 || props.failedCount > 0 || conflictCount > 0) && <span className="rounded-full bg-red-500/20 px-1 text-[9px]">{props.pendingCount + props.failedCount + conflictCount}</span>}
        <ChevronDown className="h-3 w-3" />
      </button>
      {open && (
        <div
          ref={panelRef}
          style={horizontalOffset ? { transform: `translateX(${horizontalOffset}px)` } : undefined}
          className="absolute right-0 top-9 z-50 w-[min(20rem,calc(100vw-1rem))] rounded-md border border-border bg-background p-3 text-xs shadow-xl"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
               <div className="flex items-center gap-2"><p className={`font-semibold ${color}`}>{labels[status]}</p><span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${ATTENTION_STATE_CLASS[attentionState]}`}>{ATTENTION_STATE_LABEL[attentionState]}</span></div>
              <p className="mt-1 text-muted-foreground">
                {statusMessage[status]}
              </p>
            </div>
            <span className={`h-2 w-2 rounded-full ${status === "failed" || status === "conflict" ? "bg-red-500" : status === "offline" || status === "pending" || status === "retrying" || status === "recovering" ? "bg-amber-400" : status === "confirmed" ? "bg-emerald-500" : "bg-muted-foreground"}`} />
          </div>
          {storageIssue && (
            <div role="alert" className="mt-3 rounded border border-red-500/50 bg-red-500/10 p-2 text-red-200">
              <p className="font-semibold">Local recovery needs attention</p>
              <p className="mt-1">
                Some offline actions could not be read or acknowledged locally. Accepted server work is retained; free device space or reload, then review the retained actions below.
              </p>
            </div>
          )}
           <div className="mt-3 grid grid-cols-2 gap-2 rounded bg-muted/30 p-2">
             <span>Next action</span><strong className="text-right">{failed || status === "offline" ? "Keep retained edits; retry when online" : status === "conflict" ? "Review retained conflict" : status === "pending" || status === "recovering" || status === "retrying" ? "Wait for server acknowledgment" : "Monitor"}</strong>
            <span>Production date</span><strong className="text-right">{props.date}</strong>
            <span>Connection</span><strong className="text-right">{props.connected ? "Transport live" : "Not connected"}</strong>
            <span>Last acknowledgment</span><strong className="text-right">{time(props.lastAcknowledgedAt)}</strong>
            <span>Pending writes</span><strong className="text-right">{props.pendingCount}</strong>
            <span>Failed writes</span><strong className="text-right">{props.failedCount}</strong>
            {pendingAgeMs !== null && props.pendingCount > 0 && (
              <><span>Oldest saved edit</span><strong className="text-right">{pendingAgeMs < 60_000 ? "Under 1 minute" : `${Math.floor(pendingAgeMs / 60_000)} minutes`}</strong></>
            )}
             <span>Offline actions</span><strong className="text-right">
               {intentSummary.pending + intentSummary.sending} active
               {intentSummary.blocked + intentSummary["permanently-rejected"] > 0
                 ? ` · ${intentSummary.blocked + intentSummary["permanently-rejected"]} need action`
                 : ""}
             </strong>
             <span>Operational baseline</span><strong className="text-right">
               {latestCanonicalReceipt
                 ? `Confirmed${latestCanonicalReceipt.canonicalRevision !== undefined ? ` · rev ${latestCanonicalReceipt.canonicalRevision}` : ""}`
                 : intentSummary.pending + intentSummary.sending > 0
                   ? "Provisional / pending"
                   : "No command receipt"}
             </strong>
          </div>
           {(intentSummary.accepted + intentSummary.superseded + intentSummary.rebased + intentSummary.conflicted + intentSummary["review-required"]) > 0 && (
             <p className="mt-2 text-muted-foreground">
               Offline actions: {intentSummary.accepted} accepted, {intentSummary.superseded} superseded, {intentSummary.rebased} rebased
               {intentSummary.conflicted ? `, ${intentSummary.conflicted} conflicted` : ""}
               {intentSummary["review-required"] ? `, ${intentSummary["review-required"]} need manager review` : ""}.
             </p>
           )}
           {snapshotRecovery?.scope === props.pendingScope && snapshotRecovery?.operationalReviewRequired && (
             <div className="mt-3 border-t border-border pt-2">
               <p className="font-semibold">Saved snapshot changes · review required</p>
               <p className="text-[11px] text-amber-200">Operational changes in this older saved request were not applied or replayed. The working screen uses confirmed server state. Compare the saved request before making a fresh live-control change.</p>
               <SavedRequest value={{ date: snapshotRecovery.date, requested: snapshotRecovery.payload, prior: snapshotRecovery.baseline }} />
             </div>
           )}
           {manualRecoveries.length > 0 && (
             <div className="mt-3 border-t border-border pt-2">
               <p className="mb-1 font-semibold">Saved manual corrections</p>
               <p className="text-[11px]">These are not confirmed totals. Rejected corrections remain here for manager review; the working form shows the last confirmed totals.</p>
               {manualRecoveries.map((record) => <div key={record.id} className="mt-2 rounded border border-border p-2 text-[11px]">
                 <p>{record.section} · {record.date} · {record.deliveryState === "rejected" ? "Review required" : record.deliveryState === "auth-required" ? "Sign-in required" : "Pending confirmation"}</p>
                 {record.failure && <p>{record.failure}</p>}
                 <SavedRequest value={{ runId: record.runId, requested: record.values,
                   prior: record.baseValues, observedGeneration: record.observedGeneration,
                   baseRevision: record.baseRevision, operation: record.operation }} />
               </div>)}
             </div>
           )}
           {intents.length > 0 && (
             <div className="mt-3 border-t border-border pt-2">
               <p className="mb-1 font-semibold">Offline action queue</p>
               <div className="max-h-52 space-y-2 overflow-auto">
                 {intents.slice().reverse().map((intent) => {
                   const label = intent.state === "pending" ? "Saved locally · pending"
                     : intent.state === "sending" ? "Sending"
                       : intent.state === "review-required" ? "Review required"
                         : intent.state === "conflicted" ? "Conflict requires review"
                         : intent.state === "permanently-rejected" ? "Permanently rejected"
                           : intent.state === "blocked" ? "Blocked" : intent.state;
                   return (
                     <div key={intent.id} className="rounded border border-border bg-muted/20 p-2 text-[11px]">
                       <SavedRequest value={{
                         date: intent.date, runId: intent.runId, action: intent.action,
                         observedGeneration: intent.observedGeneration, baseRevision: intent.baseRevision,
                         control: intent.control, values: intent.values, lifecycle: intent.lifecycle,
                         savedSnapshot: intent.localSnapshotReview,
                       }} />
                       <div className="flex items-start justify-between gap-2">
                         <span className="font-semibold capitalize">{intent.localSnapshotReview ? "Saved snapshot review" : intent.action === "control"
                           ? intent.control?.kind?.replaceAll("-", " ") ?? "Run control"
                           : intent.action} · {label}</span>
                         <span className="text-muted-foreground">#{intent.id.slice(-6)}</span>
                       </div>
                       <p className="mt-1 text-muted-foreground">
                         {intent.guidance ?? (intent.state === "review-required" || intent.state === "conflicted"
                           ? "A manager must review this action. It is retained and cannot be discarded."
                           : `Attempt ${intent.attempts ?? 0}`)}
                       </p>
                       {intent.canonicalAdoptedAt && (
                         <p className="mt-1 text-emerald-500">
                           Canonical result adopted
                           {intent.canonicalRevision !== undefined ? ` · revision ${intent.canonicalRevision}` : ""}
                           {intent.snapshotId ? ` · snapshot ${intent.snapshotId.slice(0, 10)}` : ""}
                         </p>
                       )}
                       {intent.state === "review-required" || intent.state === "conflicted" ? (
                         <p className="mt-1 font-medium text-amber-500">Open the manager conflict monitor for review guidance.</p>
                        ) : !["accepted", "superseded", "rebased", "sending"].includes(intent.state) && (
                         <div className="mt-2 flex gap-2">
                           {intent.state === "permanently-rejected" ? (
                             <p className="text-amber-500">Review the current run before discarding this invalid action and creating a corrected action. It cannot be retried unchanged.</p>
                           ) : (
                             <button type="button" onClick={() => { if (retryOperationalIntent(intent.id)) void flushOperationalIntentOutbox(); }}
                                className="min-h-11 rounded border border-border px-3 font-semibold hover:bg-muted/50">Retry</button>
                           )}
                           <button type="button" onClick={() => discardOperationalIntent(intent.id)}
                              className="min-h-11 rounded border border-border px-3 text-muted-foreground hover:bg-muted/50">Discard</button>
                         </div>
                       )}
                     </div>
                   );
                 })}
               </div>
             </div>
           )}
          {(failed || status === "offline" || status === "pending" || status === "recovering" || status === "retrying" || props.pendingCount > 0) && (
              <button type="button" onClick={() => { props.onRetry(); void flushOperationalIntentOutbox(); }} className="mt-3 flex min-h-11 w-full items-center justify-center gap-2 rounded bg-primary px-2 py-1.5 font-semibold text-primary-foreground hover:opacity-90">
              <RefreshCw className="h-3.5 w-3.5" /> Retry latest retained change
            </button>
          )}
          {props.canViewConflicts && (
            <button type="button" onClick={props.onOpenConflicts} className="mt-2 w-full rounded border border-border px-2 py-1.5 text-left hover:bg-muted/50">
              Open manager conflict monitor <span className="text-muted-foreground">(history only)</span>
            </button>
          )}
          <button type="button" onClick={props.onExportDiagnostics} className="mt-2 flex w-full items-center justify-center gap-2 rounded border border-border px-2 py-1.5 font-semibold hover:bg-muted/50">
            <Download className="h-3.5 w-3.5" /> Download sync diagnostics
          </button>
          <div className="mt-3 border-t border-border pt-2">
            <p className="mb-1 font-semibold">Recent sync activity</p>
            <div className="max-h-36 space-y-1 overflow-auto text-[11px] text-muted-foreground">
               {props.diagnostics.length === 0 ? <p>No activity recorded yet.</p> : props.diagnostics.slice().reverse().map((event) => (
                 <p key={event.id} data-testid={`sync-activity-${event.id}`}>
                   <span className="mr-1 text-foreground">{time(event.at)}</span>
                   {event.message}
                   {event.response ? ` [${event.response}]` : ""}
                   {event.wakeRecovery ? ` · ${formatWakeRecoveryDiagnostic(event.wakeRecovery)}` : ""}
                   {event.runId ? ` · Run ${event.runId.slice(0, 12)}` : ""}
                 </p>
               ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
