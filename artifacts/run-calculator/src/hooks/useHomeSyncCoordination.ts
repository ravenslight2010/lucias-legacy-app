import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { omitArchivedSyncHistory } from "../sharedRecordMigration";
import { createSyncBaselineGate } from "../domain/runSyncPolicy";
import type {
  ForegroundRunControlIntent,
  ForegroundStopIntent,
} from "../foregroundLifecycleIntent";
import { SingleFlightSyncQueue } from "../syncPushQueue";
import { SynchronizationStateMachine } from "../synchronizationStateMachine";
import { createForegroundSyncWakeGuard } from "../foregroundSyncWakeGuard";
import { FOREGROUND_RECOVERY_TIMEOUT_MS, fetchWithTimeout } from "../fetchWithTimeout";
import type { SyncPayload } from "../types";
import type {
  SyncMeasurementTrigger,
  WakeRecoveryOutcome,
  WakeRecoveryTrigger,
} from "../syncDiagnostics";
import { todayStr } from "../utils";
import type { AutoTrackWakeRebaseReason } from "./useAutoTrack";
import { claimManualSectionLock, clearManualSectionLocks, releaseManualSectionLock } from "../manualSectionLocks";
import { isManualSection, SYNC_HEARTBEAT_EVENT, parseSyncHeartbeat } from "@workspace/sync-contract";
import { syncRetryDelay } from "../syncRetry";
import { keepaliveForSyncWrite } from "../lib/syncWriteTransport";

/** `EventSource` ready states; literals so test doubles need no static constants. */
const EVENT_SOURCE_OPEN = 1;
const EVENT_SOURCE_CLOSED = 2;
const SSE_REOPEN_BASE_MS = 1_000;
const SSE_REOPEN_MAX_MS = 30_000;
/**
 * Longest a visible page leaves a stream in CONNECTING before replacing it.
 * A phone that resumes on a changed network can keep the browser's own
 * reconnect request pending indefinitely; EventSource has no connect timeout.
 */
export const SSE_CONNECT_STALL_MS = 15_000;
/** Three default heartbeat intervals, allowing two missed/delayed pulses. */
export const SSE_HEARTBEAT_GRACE_MS = 45_000;
/**
 * On foreground/online/pageshow, a stream still CONNECTING for at least this
 * long is replaced at once. The floor coalesces the burst of resume events
 * so they restart the stream once, not once per event.
 */
export const SSE_RESUME_RESTART_MIN_AGE_MS = 2_000;

/** Capped exponential delay before restarting a permanently closed stream. */
export function sseReopenDelay(attempt: number): number {
  const exponent = Math.max(0, Math.min(10, Math.floor(attempt)));
  return Math.min(SSE_REOPEN_MAX_MS, SSE_REOPEN_BASE_MS * 2 ** exponent);
}

type SyncWork = {
  payload: SyncPayload;
  baseSnapshot?: SyncPayload;
  pendingIntentId?: string;
  recoveryBlocked?: boolean;
  sig?: string;
  queuedAtPerf?: number;
  queuedAtEpoch?: number;
  trigger?: SyncMeasurementTrigger;
};

type SseConnection = {
  clientId: string;
  getSnapshot: () => string;
  onOpen: () => void;
  /**
   * Returns true only after an initial frame has established Home's canonical
   * baseline. Reset/rollover frames and failed handlers must return false.
   */
  onMessage: (event: MessageEvent, clientDate: string) => boolean | Promise<boolean>;
  onError: () => void;
  onInitialBaseline: (shouldPush: boolean) => void;
  onClose: () => void;
  /** A stalled connection was replaced; diagnostic only (no payloads). */
  onStalledRestart?: (reason: "watchdog" | "resume" | "heartbeat-gap", silentMs: number) => void;
};

type TodayWrite = {
  payload: SyncPayload;
  clientId: string;
  snapshotId: string;
  epoch: number;
  signal?: AbortSignal;
  queuedAtEpoch?: number;
};

type ForegroundScheduler = {
  register: (task: {
    id: string;
    cadenceMs?: number;
    runOnForeground?: boolean;
    foregroundPriority?: boolean;
    order: number;
    run: () => boolean | Promise<boolean>;
  }) => () => void;
};

export type ForegroundRecoveryAttemptContext = {
  trigger: WakeRecoveryTrigger;
  /** Cancel an obsolete read immediately when sleep/offline/owner changes. */
  signal: AbortSignal;
  /** False if another sleep/offline boundary superseded this request. */
  isCurrent: () => boolean;
  classify: (outcome: Extract<
    WakeRecoveryOutcome,
    "connectivity-retry" | "non-retryable-http" | "cancelled"
  >) => void;
};

export function createForegroundSyncTodayRequest(
  snapshot: string | undefined,
  clientDate: string = todayStr(),
): { url: string; init: RequestInit } {
  const syncTodayUrl = `/api/sync/today?today=${clientDate}`;
  return {
    url: snapshot ? `${syncTodayUrl}&snapshot=${snapshot}` : syncTodayUrl,
    init: { cache: "no-store" },
  };
}

type ForegroundAdoptionOptions<TPayload, TLifecycle, TProfile, TFactory> = {
  payload: TPayload;
  prepareLifecycle: () => { value: TLifecycle; adopted: boolean };
  persistLifecycle: (value: TLifecycle) => void;
  applyGeneralMerge: (payload: TPayload) => void;
  reconcileProfiles: () => Promise<TProfile>;
  applyProfiles: (result: TProfile) => void;
  fetchFactory: () => Promise<TFactory>;
  applyFactory: (result: TFactory) => Promise<void> | void;
  isCurrent: () => boolean;
};

/**
 * Coordinates the canonical wake adoption transaction. Lifecycle state must be
 * durable before the general merge can observe it; independent master-data
 * refreshes begin afterward and retain their profile-before-factory ordering.
 */
export function coordinateForegroundAdoption<TPayload, TLifecycle, TProfile, TFactory>({
  payload,
  prepareLifecycle,
  persistLifecycle,
  applyGeneralMerge,
  reconcileProfiles,
  applyProfiles,
  fetchFactory,
  applyFactory,
  isCurrent,
}: ForegroundAdoptionOptions<TPayload, TLifecycle, TProfile, TFactory>): {
  lifecycleAdopted: boolean;
  masterDataRefresh: Promise<void>;
} {
  const lifecycle = prepareLifecycle();
  if (lifecycle.adopted) persistLifecycle(lifecycle.value);
  if (!isCurrent()) {
    return { lifecycleAdopted: lifecycle.adopted, masterDataRefresh: Promise.resolve() };
  }
  applyGeneralMerge(payload);

  const masterDataRefresh = (async () => {
    try {
      const profileResult = await reconcileProfiles();
      if (isCurrent()) applyProfiles(profileResult);
    } catch {
      // Profile recovery is independent; retain local data and continue.
    }
    try {
      const factoryResult = await fetchFactory();
      if (!isCurrent()) return;
      await applyFactory(factoryResult);
    } catch {
      // Factory recovery is independent; retain local data and queued writes.
    }
  })();

  return { lifecycleAdopted: lifecycle.adopted, masterDataRefresh };
}

type ForegroundReleaseOptions = {
  releaseFence: () => void;
  acknowledgeRelease: () => void;
  takeQueuedWrite: () => boolean;
  replayQueuedWrite: () => void;
};

/** Releases the wake fence before any queued write is allowed to replay. */
export function releaseForegroundRecovery({
  releaseFence,
  acknowledgeRelease,
  takeQueuedWrite,
  replayQueuedWrite,
}: ForegroundReleaseOptions): void {
  releaseFence();
  acknowledgeRelease();
  if (takeQueuedWrite()) replayQueuedWrite();
}

type CancelledForegroundReleaseOptions = {
  releaseFence: () => void;
  discardQueuedWrite: () => void;
};
/** Compare with this document's startup epoch; another tab may already update shared storage. */
export function initialResetRequiresReload(
  messageEpoch: number,
  documentStartEpoch: number,
): boolean {
  return messageEpoch > documentStartEpoch;
}

/**
 * Owns Home's narrow sync transport coordination boundary. Home supplies
 * canonical state/form merge callbacks; this hook owns mutable coordination,
 * queue lifetime, and EventSource baseline/reconnect fencing. Keeping the
 * protocol callbacks injected keeps transport/recovery scheduling separate
 * from Home's existing canonical merge policy.
 */
export function useHomeSyncCoordination() {
  const synchronizationStateMachineRef = useRef(new SynchronizationStateMachine<any>());
  const syncBaselineGateRef = useRef(createSyncBaselineGate(synchronizationStateMachineRef.current));
  const isSyncApplyingRef = useRef(false);
  const syncApplyPushPendingRef = useRef(false);
  const foregroundSyncBarrierRef = useRef(false);
  const foregroundPushPendingRef = useRef(false);
  const foregroundStopIntentRef = useRef<ForegroundStopIntent | null>(null);
  const foregroundRunControlIntentRef = useRef<ForegroundRunControlIntent | null>(null);
  const foregroundRecoveryRetryRef = useRef<(() => Promise<boolean>) | null>(null);
  const foregroundRecoveryNoticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const foregroundRecoveryOwnerRef = useRef(0);
  // SSE reconnects and browser foreground signals share the same recovery
  // owner. Keep a pending reconnect signal so an early EventSource error
  // cannot be lost before Home has registered its recovery callback.
  const foregroundRecoveryRequestRef = useRef<(() => Promise<boolean>) | null>(null);
  const foregroundRecoveryRequestPendingRef = useRef(false);
  const syncPushGenerationRef = useRef(0);
  const syncPushAbortControllersRef = useRef<Set<AbortController>>(new Set());
  const syncRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncPushQueueRef = useRef(
    new SingleFlightSyncQueue<SyncWork>(synchronizationStateMachineRef.current),
  );
  const [autoTrackBlocked, setAutoTrackBlocked] = useState(false);
  const [autoTrackWakeRebaseReason, setAutoTrackWakeRebaseReason] =
    useState<AutoTrackWakeRebaseReason | null>(null);
  const [pendingForegroundStopRunId, setPendingForegroundStopRunId] = useState<string | null>(null);
  const [pendingForegroundRunControl, setPendingForegroundRunControl] =
    useState<ForegroundRunControlIntent | null>(null);
  const [foregroundSyncAcknowledgement, setForegroundSyncAcknowledgement] = useState(0);
  const [foregroundRecoveryNotice, setForegroundRecoveryNotice] = useState<{
    kind: "recovering" | "failed" | "outcome";
    message: string;
    autoDismiss?: boolean;
  } | null>(null);

  useEffect(() => {
    if (foregroundRecoveryNotice?.kind !== "outcome" || !foregroundRecoveryNotice.autoDismiss) return;
    const notice = foregroundRecoveryNotice;
    const timer = setTimeout(() => {
      // An older success must never dismiss a newer recovery or failure.
      setForegroundRecoveryNotice((current) => current === notice ? null : current);
    }, 6_000);
    return () => clearTimeout(timer);
  }, [foregroundRecoveryNotice]);

  const connectSse = useCallback((connection: SseConnection) => {
    let closed = false;
    let streamDate = todayStr();
    let source: EventSource | null = null;
    let messageChain = Promise.resolve();
    // EventSource retries a dropped stream by itself only while the browser
    // keeps it in CONNECTING. A failed reconnect (for example a proxy error
    // while a phone resumes) moves it to CLOSED permanently, which previously
    // left Home showing Offline until a full page reload. Own that restart.
    let reopenTimer: ReturnType<typeof setTimeout> | null = null;
    let reopenAttempt = 0;
    // Wall-clock start of the current not-yet-open period. Date.now is used
    // because timers are suspended while a phone is backgrounded.
    let connectingSince: number | null = null;
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatGraceMs = SSE_HEARTBEAT_GRACE_MS;
    // Enable only after the server advertises observable pulses. Older servers
    // use comment-only keepalives; do not repeatedly disconnect healthy idle days.
    let lastActivityAt: number | null = null;
    let detachHeartbeat = () => {};
    const clearHeartbeatTimer = () => {
      if (heartbeatTimer !== null) clearTimeout(heartbeatTimer);
      heartbeatTimer = null;
    };
    const requestRecovery = () => {
      const request = foregroundRecoveryRequestRef.current;
      if (request) void request();
      else foregroundRecoveryRequestPendingRef.current = true;
    };
    const clearReopenTimer = () => {
      if (reopenTimer) clearTimeout(reopenTimer);
      reopenTimer = null;
    };
    const clearStallTimer = () => {
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = null;
    };
    const isStreamClosed = (candidate: EventSource | null) =>
      !candidate || candidate.readyState === EVENT_SOURCE_CLOSED;
    const isStreamOpen = (candidate: EventSource | null) =>
      candidate?.readyState === EVENT_SOURCE_OPEN;
    const reopen = () => {
      clearReopenTimer();
      clearStallTimer();
      clearHeartbeatTimer();
      detachHeartbeat();
      if (closed) return;
      const previousSource = source;
      source = null;
      previousSource?.close();
      open(todayStr());
    };
    const restartSilentStream = () => {
      if (closed || document.hidden || !isStreamOpen(source) || lastActivityAt === null) return false;
      const silentMs = Math.max(0, Date.now() - lastActivityAt);
      if (silentMs < heartbeatGraceMs) return false;
      // Mark disconnected and close the write gate BEFORE any recovery or new
      // stream. Only canonical adoption can release retained pending changes.
      syncBaselineGateRef.current.beginConnection();
      connection.onError();
      connection.onStalledRestart?.("heartbeat-gap", silentMs);
      reopen();
      requestRecovery();
      return true;
    };
    const armHeartbeatWatchdog = () => {
      clearHeartbeatTimer();
      if (lastActivityAt === null || closed) return;
      const remaining = Math.max(1, heartbeatGraceMs - Math.max(0, Date.now() - lastActivityAt));
      heartbeatTimer = setTimeout(() => {
        heartbeatTimer = null;
        // No hidden-page polling. Resume checks wall-clock age immediately.
        if (closed || document.hidden || !isStreamOpen(source)) return;
        if (!restartSilentStream()) armHeartbeatWatchdog();
      }, remaining);
    };
    const scheduleReopen = () => {
      if (closed || reopenTimer) return;
      clearStallTimer();
      reopenTimer = setTimeout(reopen, sseReopenDelay(reopenAttempt));
      reopenAttempt += 1;
    };
    // Replace a stream that has stayed CONNECTING too long. Only the one
    // current source is ever live: reopen() closes it before opening the next.
    const armStallWatchdog = () => {
      if (closed || stallTimer) return;
      const delay = Math.max(SSE_CONNECT_STALL_MS, sseReopenDelay(reopenAttempt));
      stallTimer = setTimeout(() => {
        stallTimer = null;
        if (closed || isStreamOpen(source) || reopenTimer) return;
        // Hidden pages wait for the foreground signal instead of polling.
        if (document.hidden) return;
        connection.onStalledRestart?.(
          "watchdog",
          connectingSince === null ? delay : Math.max(0, Date.now() - connectingSince),
        );
        reopenAttempt += 1;
        reopen();
      }, delay);
    };
    // Returning to the app or regaining the network is the moment a closed or
    // stalled stream must come back; do not wait for the backoff in that case.
    const reopenIfNotLive = () => {
      if (closed || document.hidden) return;
      if (restartSilentStream()) return;
      if (isStreamOpen(source)) {
        armHeartbeatWatchdog();
        return;
      }
      if (isStreamClosed(source)) {
        reopenAttempt = 0;
        reopen();
        return;
      }
      if (isStreamOpen(source) || connectingSince === null) return;
      const connectingMs = Date.now() - connectingSince;
      if (connectingMs < SSE_RESUME_RESTART_MIN_AGE_MS) return;
      connection.onStalledRestart?.("resume", connectingMs);
      reopenAttempt = 0;
      reopen();
    };

    const open = (clientDate: string) => {
      if (closed) return;
      streamDate = clientDate;
      syncBaselineGateRef.current.beginConnection();
      const snapshot = connection.getSnapshot();
      const url = snapshot
        ? `/api/sync/events?clientId=${connection.clientId}&today=${clientDate}&snapshot=${snapshot}`
        : `/api/sync/events?clientId=${connection.clientId}&today=${clientDate}`;
      const nextSource = new EventSource(url);
      source = nextSource;
      lastActivityAt = null;
      heartbeatGraceMs = SSE_HEARTBEAT_GRACE_MS;
      clearHeartbeatTimer();
      const onHeartbeat = (event: Event) => {
        if (closed || source !== nextSource || clientDate !== todayStr()) return;
        const interval = parseSyncHeartbeat((event as MessageEvent).data);
        if (interval === null) return;
        heartbeatGraceMs = Math.max(SSE_HEARTBEAT_GRACE_MS, 3 * interval);
        lastActivityAt = Date.now();
        armHeartbeatWatchdog();
      };
      nextSource.addEventListener(SYNC_HEARTBEAT_EVENT, onHeartbeat);
      detachHeartbeat = () => nextSource.removeEventListener(SYNC_HEARTBEAT_EVENT, onHeartbeat);
      connectingSince = Date.now();
      clearStallTimer();
      armStallWatchdog();
      nextSource.onopen = () => {
        if (closed || source !== nextSource) return;
        connectingSince = null;
        clearStallTimer();
        if (streamDate !== todayStr()) return;
        reopenAttempt = 0;
        clearReopenTimer();
        connection.onOpen();
      };
      nextSource.onmessage = (event) => {
        // EventSource can deliver a queued callback after close(). Do not let
        // that old-date frame enter Home while the new stream is connecting.
        if (closed || source !== nextSource || clientDate !== todayStr()) return;
        if (lastActivityAt !== null) {
          lastActivityAt = Date.now();
          armHeartbeatWatchdog();
        }
        messageChain = messageChain.then(async () => {
          if (closed || source !== nextSource || clientDate !== todayStr()) return;
          try {
            const frame = JSON.parse(event.data as string) as {
              type?: string; event?: "acquired" | "released"; runId?: string;
              section?: string; ownerId?: string; serverTime?: number; reset?: boolean; rollover?: boolean;
              initial?: boolean;
              canonicalReconcile?: boolean;
            };
            if (frame.reset || frame.rollover || frame.initial) clearManualSectionLocks();
            if (frame.canonicalReconcile) clearManualSectionLocks();
            if (frame.type === "manual-section-lock" && frame.runId && isManualSection(frame.section)
              && frame.ownerId && frame.ownerId !== connection.clientId) {
              if (frame.event === "acquired") {
                const ageMs = Number.isFinite(frame.serverTime)
                  ? Math.max(0, Date.now() - Number(frame.serverTime))
                  : 0;
                const remainingMs = 35_000 - ageMs;
                if (remainingMs > 0) claimManualSectionLock(
                  frame.runId, frame.section, frame.ownerId, remainingMs, true,
                );
              }
              else if (frame.event === "released") releaseManualSectionLock(
                frame.runId, frame.section, frame.ownerId,
              );
              return;
            }
          } catch { /* malformed lock frames are ignored */ }
          const baselineAccepted = await connection.onMessage(event, clientDate);
          if (closed || source !== nextSource || clientDate !== todayStr()) return;
          try {
            if (
              baselineAccepted &&
              (JSON.parse(event.data as string) as { initial?: boolean }).initial
            ) {
              connection.onInitialBaseline(syncBaselineGateRef.current.completeInitialSnapshot());
            }
          } catch {
            // Home's callback preserves its existing malformed-frame tolerance.
          }
        });
      };
      nextSource.onerror = () => {
        if (closed || source !== nextSource) return;
        syncBaselineGateRef.current.beginConnection();
        clearHeartbeatTimer();
        connection.onError();
        if (nextSource.readyState === EVENT_SOURCE_CLOSED) scheduleReopen();
        else {
          // The browser keeps retrying a CONNECTING stream itself; keep the
          // earliest not-open time so repeated errors cannot defer the bound.
          connectingSince ??= Date.now();
          armStallWatchdog();
        }
        requestRecovery();
      };
    };
    const onVisibility = () => { if (!document.hidden) reopenIfNotLive(); };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", reopenIfNotLive);
    window.addEventListener("pageshow", reopenIfNotLive);

    const reconnectForDateChange = () => {
      const nextDate = todayStr();
      if (closed || nextDate === streamDate) return;
      const previousSource = source;
      source = null;
      clearHeartbeatTimer();
      detachHeartbeat();
      clearManualSectionLocks();
      previousSource?.close();
      open(nextDate);
    };

    open(streamDate);
    const dateCheck = setInterval(reconnectForDateChange, 60_000);
    return () => {
      closed = true;
      clearInterval(dateCheck);
      clearReopenTimer();
      clearStallTimer();
      clearHeartbeatTimer();
      detachHeartbeat();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", reopenIfNotLive);
      window.removeEventListener("pageshow", reopenIfNotLive);
      source?.close();
      source = null;
      connection.onClose();
      clearManualSectionLocks();
    };
  }, []);

  // The write construction lives beside queue ownership so every Home caller
  // uses the same epoch, snapshot and optional queue-age envelope.
  const writeToday = useCallback(
    ({ payload, clientId, snapshotId, epoch, signal, queuedAtEpoch }: TodayWrite) => {
      const body = JSON.stringify({
        senderId: clientId,
        payload: omitArchivedSyncHistory(payload),
        snapshotId: snapshotId || undefined,
        ...(queuedAtEpoch ? { syncMeta: { queuedAt: queuedAtEpoch } } : {}),
      });
      return fetchWithTimeout(
        `/api/sync/today?today=${todayStr()}&epoch=${epoch}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          signal,
          ...(keepaliveForSyncWrite(body) ? { keepalive: true } : {}),
        },
        10_000,
      );
    },
    [],
  );

  const requestBaselinePush = useCallback(
    () => syncBaselineGateRef.current.requestPush(),
    [],
  );

  // The manager owns wake guard and online/listener lifetime. The injected
  // recovery callback deliberately leaves canonical day/form adoption in Home.
  const registerForegroundRecovery = useCallback((
    scheduler: ForegroundScheduler,
    recover: (context: ForegroundRecoveryAttemptContext) => Promise<boolean>,
    recordDiagnostic?: (diagnostic: {
      attempts: number;
      durationMs: number;
      trigger: WakeRecoveryTrigger;
      outcome: WakeRecoveryOutcome;
    }) => void,
  ) => {
    let episode: { attempts: number; startedAt: number; trigger: WakeRecoveryTrigger } | null = null;
    let unreconciled = false;
    let disposed = false;
    let retryConnectivity = false;
    let boundaryGeneration = 0;
    let attemptController: AbortController | null = null;
    let attemptStartedAtMs: number | null = null;
    let recoveryInFlight = false;
    let wasHidden = document.hidden;
    const invalidateBoundary = () => {
      boundaryGeneration += 1;
      attemptController?.abort();
    };
    const onVisibilityBoundary = () => {
      if (wasHidden !== document.hidden) {
        wasHidden = document.hidden;
        invalidateBoundary();
      }
    };
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retries = 0;
    const clearRetry = () => {
      if (retryTimer !== null) clearTimeout(retryTimer);
      retryTimer = null;
    };
    const recordDiagnosticSafely = (diagnostic: {
      attempts: number;
      durationMs: number;
      trigger: WakeRecoveryTrigger;
      outcome: WakeRecoveryOutcome;
    }) => {
      try {
        recordDiagnostic?.(diagnostic);
      } catch {
        // Best-effort local diagnostics must never hold the recovery barrier.
      }
    };
    const finishEpisode = (outcome: Exclude<WakeRecoveryOutcome, "in-progress">) => {
      if (!episode) return;
      recordDiagnosticSafely({
        attempts: episode.attempts,
        durationMs: Math.max(0, Date.now() - episode.startedAt),
        trigger: episode.trigger,
        outcome,
      });
      episode = null;
    };
    const recoverAttempt = async (trigger: WakeRecoveryTrigger): Promise<boolean> => {
      if (!episode) episode = { attempts: 0, startedAt: Date.now(), trigger };
      const attemptEpisode = episode;
      episode.attempts += 1;
      let classified: Extract<
        WakeRecoveryOutcome,
        "connectivity-retry" | "non-retryable-http" | "cancelled"
      > = "connectivity-retry";
      const attemptBoundary = boundaryGeneration;
      const controller = new AbortController();
      attemptController = controller;
      attemptStartedAtMs = Date.now();
      recordDiagnosticSafely({
        attempts: episode.attempts,
        durationMs: Math.max(0, Date.now() - episode.startedAt),
        trigger,
        outcome: "in-progress",
      });
      let recovered = false;
      try {
        recovered = await recover({
          trigger,
          signal: controller.signal,
          isCurrent: () => !disposed && !controller.signal.aborted && attemptBoundary === boundaryGeneration,
          classify: (outcome) => { classified = outcome; },
        });
      } catch {
        // A recovery callback should classify and contain its own request
        // errors, but an unexpected exception must not leave the wake fence in
        // an endless "recovering" state with no retry control.
        if (!disposed && !controller.signal.aborted && attemptBoundary === boundaryGeneration) {
          classified = "connectivity-retry";
          setForegroundRecoveryNotice({
            kind: "failed",
            message: "Couldn't finish recovery. Your local work is retained and tracking remains paused. Retry recovery when connected.",
          });
        }
      } finally {
        if (attemptController === controller) {
          attemptStartedAtMs = null;
        }
      }
      // A successful response from BEFORE a second sleep/offline transition
      // cannot settle the next wake. Let the coalesced signal pull again.
      if (!disposed && attemptBoundary !== boundaryGeneration) {
        retryConnectivity = true;
        return false;
      }
      if (episode !== attemptEpisode) return recovered;
      retryConnectivity = !recovered && classified === "connectivity-retry";
      if (disposed) finishEpisode("background-stop");
      else if (recovered) finishEpisode("success");
      else if (classified !== "connectivity-retry") finishEpisode(classified);
      return recovered;
    };
    let nextTrigger: WakeRecoveryTrigger = "manual";
    const reconcile = createForegroundSyncWakeGuard(() => recoverAttempt(
      episode ? "retry" : nextTrigger,
    ), () => retryConnectivity);
    const requestRecovery = async (trigger: WakeRecoveryTrigger): Promise<boolean> => {
      if (disposed) return false;
      clearRetry();
      // A phone browser may resume with a focus event but omit the matching
      // visibility boundary. In that case the old request's timer can remain
      // suspended, and normal single-flight coalescing would queue this wake
      // behind a read that cannot settle. Once its shared deadline has elapsed,
      // invalidate that attempt; its generation fence prevents late adoption,
      // and the queued wake performs one fresh canonical read.
      if (
        trigger !== "retry"
        && recoveryInFlight
        && attemptStartedAtMs !== null
        && Date.now() - attemptStartedAtMs >= FOREGROUND_RECOVERY_TIMEOUT_MS
      ) {
        invalidateBoundary();
      }
      if (trigger !== "retry" && !recoveryInFlight) retries = 0;
      unreconciled = true;
      if (!episode) nextTrigger = trigger;
      recoveryInFlight = true;
      let recovered: boolean;
      try {
        recovered = await reconcile();
      } finally {
        recoveryInFlight = false;
      }
      if (recovered || !retryConnectivity) unreconciled = false;
      // Retry from completion, not from a shared periodic job that may itself
      // be blocked by profile/factory requests. All signals share one guard.
      // Keep transient connectivity failures recovering while this page is
      // visible. syncRetryDelay caps the interval at 30s; hidden tabs wait for
      // the foreground/online signal instead of polling in the background.
      if (!disposed && unreconciled && retryTimer === null) {
        const delay = syncRetryDelay(retries++);
        retryTimer = setTimeout(() => {
          retryTimer = null;
          if (!document.hidden) void requestRecovery("retry");
        }, delay);
      }
      return recovered;
    };
    const requestManualRecovery = () => requestRecovery("manual");
    const requestSseRecovery = () => requestRecovery("sse-reconnect");
    foregroundRecoveryRequestRef.current = requestSseRecovery;
    if (foregroundRecoveryRequestPendingRef.current) {
      foregroundRecoveryRequestPendingRef.current = false;
      void requestRecovery("sse-reconnect");
    }
    const onOnline = () => {
      // `online` is the recovery signal when a failed pull was left pending
      // by a browser transport. Do not discard it because the page still
      // reports hidden: WebKit can deliver the reconnect event before it
      // updates visibility, and the wake guard keeps the retry bounded.
      void requestRecovery("online");
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", invalidateBoundary);
    // Capture the boundary before the scheduler's foreground listener starts
    // a request, regardless of effect-registration order.
    document.addEventListener("visibilitychange", onVisibilityBoundary, true);
    const unregister = scheduler.register({
      id: "foreground-reconcile",
      runOnForeground: true,
      foregroundPriority: true,
      order: 0,
      run: () => requestRecovery("foreground"),
    });
    return {
      reconcile: requestManualRecovery,
      dispose: () => {
        disposed = true;
        attemptController?.abort();
        clearRetry();
        unreconciled = false;
        finishEpisode("background-stop");
        if (foregroundRecoveryRequestRef.current === requestSseRecovery) {
          foregroundRecoveryRequestRef.current = null;
        }
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", invalidateBoundary);
        document.removeEventListener("visibilitychange", onVisibilityBoundary, true);
        unregister();
      },
    };
  }, []);

  return useMemo(() => ({
    syncBaselineGateRef,
    synchronizationStateMachineRef,
    isSyncApplyingRef,
    syncApplyPushPendingRef,
    foregroundSyncBarrierRef,
    foregroundPushPendingRef,
    foregroundStopIntentRef,
    foregroundRunControlIntentRef,
    foregroundRecoveryRetryRef,
    foregroundRecoveryNoticeTimerRef,
    foregroundRecoveryOwnerRef,
    syncPushGenerationRef,
    syncPushAbortControllersRef,
    syncRetryTimerRef,
    syncPushQueueRef,
    connectSse,
    writeToday,
    requestBaselinePush,
    registerForegroundRecovery,
    autoTrackBlocked,
    setAutoTrackBlocked,
    autoTrackWakeRebaseReason,
    setAutoTrackWakeRebaseReason,
    pendingForegroundStopRunId,
    setPendingForegroundStopRunId,
    pendingForegroundRunControl,
    setPendingForegroundRunControl,
    foregroundSyncAcknowledgement,
    setForegroundSyncAcknowledgement,
    foregroundRecoveryNotice,
    setForegroundRecoveryNotice,
  }), [
    autoTrackBlocked,
    autoTrackWakeRebaseReason,
    connectSse,
    foregroundRecoveryNotice,
    foregroundSyncAcknowledgement,
    pendingForegroundStopRunId,
    registerForegroundRecovery,
    requestBaselinePush,
    writeToday,
  ]);
}

/**
 * A cancelled recovery has no mounted owner that can safely replay work.
 * Discard its queued write before releasing the fence so the next owner cannot
 * observe and publish a stale pre-wake mutation.
 */
export function releaseCancelledForegroundRecovery({
  releaseFence,
  discardQueuedWrite,
}: CancelledForegroundReleaseOptions): void {
  discardQueuedWrite();
  releaseFence();
}
