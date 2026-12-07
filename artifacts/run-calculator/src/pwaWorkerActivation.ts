/** Request manual activation without tying it to the extendable message event. */
export function requestWorkerSkipWaiting(
  message: unknown,
  skipWaiting: () => Promise<unknown>,
  reportFailure: (error: unknown) => void,
): boolean {
  if (!message || typeof message !== "object"
    || (message as { type?: unknown }).type !== "SKIP_WAITING") return false;
  // The update coordinator observes actual activation. Holding message
  // waitUntil on this promise can keep an in-flight event alive while the
  // waiting worker's activation is itself pending, so do not extend the event.
  try {
    void skipWaiting().catch(reportFailure);
  } catch (error) {
    reportFailure(error);
  }
  return true;
}
