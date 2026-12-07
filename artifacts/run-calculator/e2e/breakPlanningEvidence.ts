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
  ];
  for (const origin of input.successfulOrigins) {
    const host = new URL(origin).host;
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
  const inFlight = new Set<Request>();
  const navigationRequests = new WeakSet<Request>();

  const apiPath = (request: Request): string | undefined => {
    try {
      const url = new URL(request.url());
      return /^\/api(?:\/|$)/.test(url.pathname) ? url.pathname : undefined;
    } catch {
      return undefined;
    }
  };

  page.on("request", (request) => {
    if (
      request.isNavigationRequest()
      && request.frame() === page.mainFrame()
    ) {
      for (const pending of inFlight) {
        const path = apiPath(pending);
        if (!path) continue;
        navigationRequests.add(pending);
        navigationPaths.add(path);
      }
    }
    inFlight.add(request);
  });
  page.on("response", (response) => {
    inFlight.delete(response.request());
    if (response.ok()) successfulOrigins.add(new URL(response.url()).origin);
  });
  page.on("requestfinished", (request) => inFlight.delete(request));
  page.on("requestfailed", (request) => {
    inFlight.delete(request);
    const failure = request.failure()?.errorText;
    if (
      !navigationRequests.has(request)
      || (failure !== "Load request cancelled" && failure !== "net::ERR_ABORTED")
    ) {
      return;
    }
    const path = apiPath(request);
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
      errors.push(error.message);
    }
  });
}
