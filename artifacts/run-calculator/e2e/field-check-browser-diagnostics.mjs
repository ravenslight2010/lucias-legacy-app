/**
 * WPE splits network-console messages at the first colon into Error.name/message.
 * Classify (never discard) only the observed same-origin reload diagnostics.
 * The caller must additionally verify fresh successful reads after each reload.
 */
export function reloadNetworkPath(
  error,
  {
    engine,
    reloading,
    origin,
    paths = ["/api/incidents", "/api/factory-data"],
  },
) {
  if (engine !== "webkit" || !reloading) return null;
  const suffix = " due to access control checks.";
  let protocol;
  let hostAndPath;
  const splitConsoleError = error.name.match(/^Fetch API cannot load (https?)$/);
  if (splitConsoleError && error.message.endsWith(suffix)) {
    protocol = splitConsoleError[1];
    hostAndPath = error.message.slice(0, -suffix.length);
  } else if (error.name === "TypeError") {
    const pageError = error.message.match(
      /^Fetch API cannot load (https?):\s*(\/+\S+) due to access control checks\.$/,
    );
    if (pageError) {
      protocol = pageError[1];
      hostAndPath = pageError[2];
    } else {
      // WPE can split a port-bearing same-origin URL into a host-only error.
      const pathOnlyError = error.message.match(
        /^\/([^/\s]+)(\/api\/[^\s?]+)(?:\?[^\s]*)? due to access control checks\.$/,
      );
      if (!pathOnlyError) return null;
      let pageOrigin;
      try {
        pageOrigin = new URL(origin);
      } catch {
        return null;
      }
      if (pathOnlyError[1] !== pageOrigin.host) return null;
      return paths.includes(pathOnlyError[2]) ? pathOnlyError[2] : null;
    }
  } else {
    return null;
  }

  try {
    const url = new URL(`${protocol}://${hostAndPath.replace(/^\/+/, "")}`);
    return url.origin === origin && paths.includes(url.pathname)
      ? url.pathname
      : null;
  } catch {
    return null;
  }
}
