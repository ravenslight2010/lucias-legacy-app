/**
 * Coordinates optional background downloads with the authenticated Home
 * opening. On slow phone connections the first Run view is limited by how many
 * bytes compete for the link, so optional warm-ups (for example the workbook
 * import tools) wait until Home has committed its first view and the main
 * thread has had a quiet moment.
 */

type Waiter = () => void;

let homeOpened = false;
const waiters = new Set<Waiter>();

/** Called by Home after its first committed render. Idempotent. */
export function markHomeOpened(): void {
  if (homeOpened) return;
  homeOpened = true;
  const pending = [...waiters];
  waiters.clear();
  for (const waiter of pending) waiter();
}

export function hasHomeOpened(): boolean {
  return homeOpened;
}

/** Test-only reset so each test starts from a signed-out opening. */
export function resetHomeOpeningForTests(): void {
  homeOpened = false;
  waiters.clear();
}

type IdleWindow = {
  requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
  cancelIdleCallback?: (handle: number) => void;
};

/**
 * Run `callback` once Home has opened and the browser reports an idle period
 * (bounded by `idleTimeoutMs`). Returns a cancel function; cancelling before
 * the callback runs prevents it entirely.
 */
export function afterHomeOpening(
  callback: () => void,
  { idleTimeoutMs = 4_000, settleDelayMs = 1_000 }: { idleTimeoutMs?: number; settleDelayMs?: number } = {},
): () => void {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let idleHandle: number | null = null;
  const idleWindow: IdleWindow | undefined =
    typeof window === "undefined" ? undefined : (window as unknown as IdleWindow);

  const run = () => {
    if (cancelled) return;
    cancelled = true;
    callback();
  };
  const scheduleIdle = () => {
    if (cancelled) return;
    // A short settle delay lets the first view's own follow-up requests
    // (live data, sync status) start before optional downloads join them.
    timer = setTimeout(() => {
      timer = null;
      if (cancelled) return;
      if (idleWindow?.requestIdleCallback) {
        idleHandle = idleWindow.requestIdleCallback(run, { timeout: idleTimeoutMs });
      } else {
        run();
      }
    }, settleDelayMs);
  };

  if (homeOpened) scheduleIdle();
  else waiters.add(scheduleIdle);

  return () => {
    cancelled = true;
    waiters.delete(scheduleIdle);
    if (timer !== null) clearTimeout(timer);
    if (idleHandle !== null) idleWindow?.cancelIdleCallback?.(idleHandle);
  };
}
