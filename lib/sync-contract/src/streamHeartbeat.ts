/** Transport liveness only: never a canonical snapshot or write receipt. */
export const SYNC_HEARTBEAT_EVENT = "sync-heartbeat";
export const DEFAULT_SYNC_HEARTBEAT_MS = 15_000;
export const MIN_SYNC_HEARTBEAT_MS = 1_000;
export const MAX_SYNC_HEARTBEAT_MS = 120_000;

export function syncHeartbeatInterval(value: unknown): number {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? Math.min(MAX_SYNC_HEARTBEAT_MS, Math.max(MIN_SYNC_HEARTBEAT_MS, Math.round(number)))
    : DEFAULT_SYNC_HEARTBEAT_MS;
}

/** Bounded untrusted wire input; malformed pulses cannot extend freshness. */
export function parseSyncHeartbeat(data: unknown): number | null {
  if (typeof data !== "string" || data.length > 128) return null;
  try {
    const value = JSON.parse(data);
    return value && typeof value === "object" && !Array.isArray(value)
      && Object.keys(value).length === 1
      && Number.isInteger(value.intervalMs)
      && value.intervalMs >= MIN_SYNC_HEARTBEAT_MS
      && value.intervalMs <= MAX_SYNC_HEARTBEAT_MS
      ? value.intervalMs : null;
  } catch {
    return null;
  }
}

export function syncHeartbeatFrame(intervalMs: number): string {
  return `event: ${SYNC_HEARTBEAT_EVENT}\ndata: ${JSON.stringify({ intervalMs: syncHeartbeatInterval(intervalMs) })}\n\n`;
}
