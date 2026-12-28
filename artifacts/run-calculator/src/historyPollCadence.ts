// V3-inspired adaptive polling for completed-history reconciliation. A quiet
// floor tablet gradually backs off; any changed snapshot or foreground event
// resets the streak so normal freshness resumes immediately.
export const HISTORY_POLL_BASE_MS = 60_000;
export const HISTORY_POLL_MAX_MS = 240_000;
export const HISTORY_POLL_JITTER_MS = 12_000;

export function nextHistoryPollDelayMs(consecutiveUnchanged: number): number {
  if (!Number.isInteger(consecutiveUnchanged) || consecutiveUnchanged < 0) {
    throw new TypeError("consecutiveUnchanged must be a non-negative integer.");
  }
  const factor = 1 + Math.min(consecutiveUnchanged, 6) * 0.5;
  return Math.min(
    Math.round(HISTORY_POLL_BASE_MS * factor),
    HISTORY_POLL_MAX_MS,
  );
}

export function historyPollJitterMs(random = Math.random): number {
  if (typeof random !== "function") {
    throw new TypeError("random must be a function.");
  }
  const value = random();
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value >= 1
  ) {
    throw new RangeError("random must return a finite value in [0, 1).");
  }
  return Math.floor(value * HISTORY_POLL_JITTER_MS);
}
