import type { Page, Request } from "@playwright/test";

/** WebKit reports cancelled old-document fetches as access-control messages.
 * Only recognize observed API origins, exact paths and a recorded navigation.
 * Real request failures and save responses are checked independently.
 */
export function cancelledDocumentMessage(input: {
  webkit: boolean;
  text: string;
  successfulOrigins: ReadonlySet<string>;
  navigationPaths: ReadonlySet<string>;
  duringReload: boolean;
}): string | undefined {
  if (!input.webkit || !input.text.endsWith("due to access control checks.")) return;
  const paths = [
    "/api/run-templates",
    "/api/incidents/actionable-count",
    "/api/incidents",
    "/api/field-checks/observations",
    "/api/brand-profiles",
    "/api/die-types",
    "/api/factory-data/operational",
    "/api/qc/import-review-badges",
    "/api/supervisor-pin",
    "/api/sync/today",
    "/api/sync/auto-track/claim",
    "/api/factory-data",
    "/app-build.json",
  ];
  for (const origin of input.successfulOrigins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      continue;
    }
    if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") continue;
    const host = parsedOrigin.host;
    const path = paths.find(path =>
      input.text.includes(`${host}${path} `) || input.text.includes(`${host}${path}?`));
    if (path && (input.duringReload || input.navigationPaths.has(path))) return path;
  }
}

/** Retain browser errors except exact WebKit API reads cancelled by navigation. */
export function captureNavigationPageErrors(
  page: Page,
  webkit: boolean,
  errors: string[],
  classifiedPaths: string[] = [],
): void {
  const successfulOrigins = new Set<string>();
  const navigationPaths = new Set<string>();
  const cancelledPaths = new Set<string>();
  const navigationMethods = new Map<string, Set<string>>();
  const navigationFailures = new Map<string, string[]>();
  const inFlight = new Set<Request>();
  const navigationRequests = new WeakSet<Request>();
  try {
    // The collector may be attached immediately before a full navigation, so
    // the current document itself is evidence that its origin was reachable.
    const url = new URL(page.url());
    if (url.protocol === "http:" || url.protocol === "https:") {
      successfulOrigins.add(url.origin);
    }
  } catch {
    // about:blank has no API origin to classify.
  }

  const apiPath = (request: Request): string | undefined => {
    try {
      const url = new URL(request.url());
      return /^\/api(?:\/|$)/.test(url.pathname) || url.pathname === "/app-build.json"
        ? url.pathname
        : undefined;
    } catch {
      return undefined;
    }
  };
  let mainFrameNavigationPending = false;

  page.on("request", (request) => {
    if (
      request.isNavigationRequest()
      && request.frame() === page.mainFrame()
    ) {
      mainFrameNavigationPending = true;
      navigationPaths.clear();
      cancelledPaths.clear();
      navigationMethods.clear();
      navigationFailures.clear();
      for (const pending of inFlight) {
        const path = apiPath(pending);
        if (!path) continue;
        navigationRequests.add(pending);
        navigationPaths.add(path);
        const methods = navigationMethods.get(path) ?? new Set<string>();
        methods.add(pending.method());
        navigationMethods.set(path, methods);
      }
    }
    if (mainFrameNavigationPending) {
      const path = apiPath(request);
      if (path) {
        navigationRequests.add(request);
        navigationPaths.add(path);
      }
    }
    inFlight.add(request);
  });
  page.on("framenavigated", (frame) => {
    if (frame === page.mainFrame()) mainFrameNavigationPending = false;
  });
  page.on("response", (response) => {
    inFlight.delete(response.request());
    if (!response.ok()) return;
    try {
      const url = new URL(response.url());
      if (url.protocol === "http:" || url.protocol === "https:") {
        successfulOrigins.add(url.origin);
      }
    } catch {
      // Non-URL response identifiers cannot establish an API origin.
    }
  });
  page.on("requestfinished", (request) => inFlight.delete(request));
  page.on("requestfailed", (request) => {
    inFlight.delete(request);
    const failure = request.failure()?.errorText;
    const path = apiPath(request);
    if (navigationRequests.has(request) && path) {
      const failures = navigationFailures.get(path) ?? [];
      failures.push(`${request.method()} (${failure ?? "unknown"})`);
      navigationFailures.set(path, failures);
    }
    if (
      !navigationRequests.has(request)
      || (failure !== "Load request cancelled" && failure !== "net::ERR_ABORTED")
    ) {
      return;
    }
    if (path) cancelledPaths.add(path);
  });
  page.on("pageerror", (error) => {
    const path = cancelledDocumentMessage({
      webkit,
      text: error.message,
      successfulOrigins,
      navigationPaths,
      duringReload: false,
    });
    if (path && cancelledPaths.has(path)) {
      classifiedPaths.push(path);
    } else {
      const details = path && navigationPaths.has(path)
        ? ` [navigation methods: ${[...(navigationMethods.get(path) ?? [])].join(", ") || "none"}; failed requests: ${(navigationFailures.get(path) ?? []).join(", ") || "none"}]`
        : "";
      errors.push(`${error.message}${details}`);
    }
  });
}
