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
