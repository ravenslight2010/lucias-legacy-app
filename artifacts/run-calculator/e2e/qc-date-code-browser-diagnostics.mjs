/**
 * WPE projects javascript-source network console messages as pageerror and
 * splits their first colon into Error.name/message. Retain these diagnostics,
 * but do not make a scoped QC test certify unrelated background endpoints.
 * This identifies the message, not its underlying cause or harmlessness.
 */
export function isBackgroundWebKitNetworkDiagnostic(
  error,
  engine,
  allowedPaths = ["/api/me", "/app-build.json", "/api/incidents", "/api/field-checks/observations"],
) {
  if (engine !== "webkit" || !/^Fetch API cannot load https?$/.test(error.name)) return false;
  const suffix = " due to access control checks.";
  if (!error.message.endsWith(suffix)) return false;
  try {
    const protocol = error.name.slice("Fetch API cannot load ".length);
    const url = new URL(`${protocol}:/${error.message.slice(0, -suffix.length)}`);
    return ["127.0.0.1", "localhost"].includes(url.hostname)
      && allowedPaths.includes(url.pathname);
  } catch {
    return false;
  }
}

/** WebKit can block pagehide telemetry before emitting a request event. */
export function consumeWebKitUnloadTelemetryDiagnostic(error, engine, context) {
  if (context.now < context.pageHiddenAt || context.now - context.pageHiddenAt > 2_000
    || !context.successfulOrigins.has(context.origin)) return null;
  if (!isBackgroundWebKitNetworkDiagnostic(
    error, engine, ["/api/incidents", "/api/field-checks/observations"],
  )) return null;
  const protocol = error.name.slice("Fetch API cannot load ".length);
  const suffix = " due to access control checks.";
  const url = new URL(`${protocol}:/${error.message.slice(0, -suffix.length)}`);
  if (url.origin !== context.origin || !context.paths.has(url.pathname)) return null;
  context.paths.delete(url.pathname);
  return url.pathname;
}

/**
 * A closing document can send its final PUT after beforeunload but before the
 * navigation request. Only a separately observed 2xx response proves that
 * write was acknowledged. Never excuse a missing/failed save or new-document
 * error merely because it shares the sync path.
 */
export function consumeAcknowledgedWebKitNavigationWriteDiagnostic(error, engine, context) {
  if (!context.capturedBeforeCommit || !Number.isFinite(context.committedAt)
    || context.now < context.navigationAt || context.now > context.committedAt
    || context.now - context.navigationAt > 2_000
    || !context.originWasSuccessful || context.overflowed) return null;
  if (!isBackgroundWebKitNetworkDiagnostic(error, engine, ["/api/sync/today"])) return null;
  const protocol = error.name.slice("Fetch API cannot load ".length);
  const suffix = " due to access control checks.";
  const url = new URL(`${protocol}:/${error.message.slice(0, -suffix.length)}`);
  if (url.origin !== context.origin) return null;
  const writes = context.writes.filter((write) => write.url === url.href
    && write.documentGeneration === context.documentGeneration
    && (write.startedAt >= context.navigationAt || write.wasPendingAtBoundary === true)
    && write.startedAt <= context.now);
  if (!writes.length || writes.some((write) => write.method !== "PUT"
    || !(write.status >= 200 && write.status < 300))) return null;
  const write = writes.find((candidate) => !context.consumedWrites.has(candidate));
  if (!write) return null;
  context.consumedWrites.add(write);
  return url.pathname;
}
