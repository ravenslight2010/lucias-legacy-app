import type { Page, Request } from "@playwright/test";

const CANCELLED_DOCUMENT_DIAGNOSTIC_PATHS = [
  "/api/run-templates",
  "/api/merged-away",
  "/api/me",
  "/api/duplicate-reviews",
  "/api/incidents/actionable-count",
  "/api/incidents",
  "/api/applicator-batch-evidence",
  "/api/master-data/bootstrap",
  "/api/field-checks/observations",
  "/api/brand-profiles",
  "/api/die-types",
  "/api/factory-data/operational",
  "/api/qc/import-review-badges",
  "/api/supervisor-pin",
  "/api/sync/today",
  "/api/sync/auto-track/claim",
  "/api/factory-data",
  "/api/master-data/bootstrap",
  "/app-build.json",
] as const;
const SAFE_REQUEST_EVIDENCE_PATHS = new Set<string>([
  ...CANCELLED_DOCUMENT_DIAGNOSTIC_PATHS,
  "/api/merged-away",
  "/api/spec-import-aliases",
  "/api/photo-aliases",
]);

function observedRequestEvidencePath(input: {
  webkit: boolean;
  text: string;
  successfulOrigins: ReadonlySet<string>;
}): string | undefined {
  if (!input.webkit || !input.text.endsWith("due to access control checks.")) return;
  for (const origin of input.successfulOrigins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      continue;
    }
    if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") continue;
    const path = [...SAFE_REQUEST_EVIDENCE_PATHS].find((candidate) =>
      input.text.includes(`${parsedOrigin.host}${candidate} `)
      || input.text.includes(`${parsedOrigin.host}${candidate}?`));
    if (path) return path;
  }
}

function observedAccessControlPath(input: {
  webkit: boolean;
  text: string;
  successfulOrigins: ReadonlySet<string>;
}): string | undefined {
  if (!input.webkit || !input.text.endsWith("due to access control checks.")) return;
  for (const origin of input.successfulOrigins) {
    let parsedOrigin: URL;
    try {
      parsedOrigin = new URL(origin);
    } catch {
      continue;
    }
    if (parsedOrigin.protocol !== "http:" && parsedOrigin.protocol !== "https:") continue;
    const host = parsedOrigin.host;
    const path = CANCELLED_DOCUMENT_DIAGNOSTIC_PATHS.find((candidate) =>
      input.text.includes(`${host}${candidate} `)
      || input.text.includes(`${host}${candidate}?`));
    if (path) return path;
  }
}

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
  const path = observedAccessControlPath(input);
  return path && (input.duringReload || input.navigationPaths.has(path))
    ? path
    : undefined;
}

/** Retain browser errors except exact WebKit API reads proven to be cancelled. */
export function captureNavigationPageErrors(
  page: Page,
  webkit: boolean,
  errors: string[],
  classifiedPaths: string[] = [],
): void {
  type ApiFailureEvidence = {
    operationCategory?: string;
    requestRoute?: string;
    requestOutcome?: string;
    elapsedMs?: number;
    backgroundObserved?: boolean;
    connectivity?: string;
    httpStatus?: number;
    reasonCode?: string;
    cancellationClassification?: string;
  };
  type FetchRejectionEvidence = {
    path: string;
    method: string;
    errorName: string;
    accessControlMessage: boolean;
    loadFailureMessage: boolean;
  };
  type UnhandledRejectionEvidence = {
    at: number;
    path: string;
    errorName: string;
    accessControlMessage: boolean;
    loadFailureMessage: boolean;
  };
  const installApiFailureRecorder = (recordFetchRejections: boolean) => {
    const target = window as typeof window & {
      __e2eApiFailureEvidence?: ApiFailureEvidence[];
      __e2eFetchRejectionEvidence?: FetchRejectionEvidence[];
      __e2eUnhandledRejectionEvidence?: UnhandledRejectionEvidence[];
      __e2eApiFailureRecorderInstalled?: boolean;
    };
    if (target.__e2eApiFailureRecorderInstalled) return;
    target.__e2eApiFailureRecorderInstalled = true;
    target.__e2eApiFailureEvidence = [];
    target.__e2eFetchRejectionEvidence = [];
    target.__e2eUnhandledRejectionEvidence = [];
    window.addEventListener("unhandledrejection", (event) => {
      const reason = event.reason as { name?: unknown; message?: unknown } | null;
      const message = String(reason?.message ?? event.reason ?? "");
      const urlMatch = message.match(/https?:\/\/[^\s]+/);
      let path = "/other";
      if (urlMatch) {
        try {
          const pathname = new URL(urlMatch[0]).pathname;
          if (/^\/api(?:\/[a-z0-9_-]+)+$/i.test(pathname) || pathname === "/app-build.json") {
            path = pathname;
          } else if (pathname.startsWith("/api/")) {
            path = `/api/${pathname.split("/")[2]}`;
          }
        } catch {
          // Keep only the error class if the URL cannot be safely parsed.
        }
      }
      target.__e2eUnhandledRejectionEvidence?.push({
        at: Date.now(),
        path,
        errorName: String(reason?.name ?? "unknown"),
        accessControlMessage: message.endsWith("due to access control checks."),
        loadFailureMessage: /load failed|load request cancelled/i.test(message),
      });
      if (
        target.__e2eUnhandledRejectionEvidence
        && target.__e2eUnhandledRejectionEvidence.length > 12
      ) {
        target.__e2eUnhandledRejectionEvidence.splice(
          0,
          target.__e2eUnhandledRejectionEvidence.length - 12,
        );
      }
    });
    window.addEventListener("app:api-failure", (event) => {
      const detail = (event as CustomEvent<ApiFailureEvidence>).detail;
      if (!detail || typeof detail !== "object") return;
      target.__e2eApiFailureEvidence?.push({
        operationCategory: detail.operationCategory,
        requestRoute: detail.requestRoute,
        requestOutcome: detail.requestOutcome,
        elapsedMs: detail.elapsedMs,
        backgroundObserved: detail.backgroundObserved,
        connectivity: detail.connectivity,
        httpStatus: detail.httpStatus,
        reasonCode: detail.reasonCode,
        cancellationClassification: detail.cancellationClassification,
      });
      if (target.__e2eApiFailureEvidence && target.__e2eApiFailureEvidence.length > 12) {
        target.__e2eApiFailureEvidence.splice(0, target.__e2eApiFailureEvidence.length - 12);
      }
    });
    // WebKit's inspector installs its own Fetch wrapper. Leave native Fetch
    // untouched there and keep route evidence in Playwright request events.
    if (!recordFetchRejections) return;
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      // Request objects can cross WebKit realms, where instanceof Request is
      // false even though the standard url/method fields remain available.
      const requestLike = input && typeof input === "object"
         ? input as { url?: unknown; href?: unknown; method?: unknown }
        : undefined;
      let inputUrl = String(input);
      let inputMethod = "GET";
      let urlFieldType = "unavailable";
      let hrefFieldType = "unavailable";
      try {
        urlFieldType = typeof requestLike?.url;
        hrefFieldType = typeof requestLike?.href;
        if (typeof requestLike?.url === "string") inputUrl = requestLike.url;
        else if (typeof requestLike?.href === "string") inputUrl = requestLike.href;
        if (typeof requestLike?.method === "string") inputMethod = requestLike.method;
      } catch {
        // Native Request/URL accessors can reject foreign-realm receivers.
      }
      const method = (init?.method ?? inputMethod).toUpperCase();
      let path = "/other";
      let stringifiedPath: string | null = null;
      try {
        const pathname = new URL(inputUrl, window.location.href).pathname;
        path = SAFE_REQUEST_EVIDENCE_PATHS.has(pathname)
          ? pathname
          : pathname.startsWith("/api/")
            ? `/api/${pathname.split("/")[2]}`
            : pathname === "/app-build.json" ? pathname : "/other";
      } catch {
        // Do not retain unparsed URLs or query values in browser test artifacts.
      }
      try {
        const rendered = String(input);
        if (rendered.startsWith("http://") || rendered.startsWith("https://") || rendered.startsWith("/")) {
          stringifiedPath = new URL(rendered, window.location.href).pathname;
        }
      } catch {
        // The diagnostic falls back to property types rather than raw input.
      }
      try {
        return await originalFetch(input, init);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        target.__e2eFetchRejectionEvidence?.push({
          path,
          method,
          inputKind: (() => {
            try { return Object.prototype.toString.call(input).slice(0, 32); } catch { return "unavailable"; }
          })(),
          urlFieldType,
          hrefFieldType,
          stringifiedPath,
          errorName: String((error as { name?: unknown } | null)?.name ?? "unknown"),
          accessControlMessage: message.endsWith("due to access control checks."),
          loadFailureMessage: /load failed|load request cancelled/i.test(message),
        });
        if (target.__e2eFetchRejectionEvidence && target.__e2eFetchRejectionEvidence.length > 12) {
          target.__e2eFetchRejectionEvidence.splice(0, target.__e2eFetchRejectionEvidence.length - 12);
        }
        throw error;
      }
    };
  };
  if (typeof page.addInitScript === "function") {
    void page.addInitScript(installApiFailureRecorder, !webkit).catch(() => {});
  }
  if (typeof page.evaluate === "function") {
    void page.evaluate(installApiFailureRecorder, !webkit).catch(() => {});
  }
  const successfulOrigins = new Set<string>();
  const navigationPaths = new Set<string>();
  const cancelledPaths = new Set<string>();
  const cancelledReadPathCounts = new Map<string, { count: number; lastAt: number }>();
  const pendingWebKitReadErrors: Array<{
    text: string;
    recorded: string;
    at: number;
  }> = [];
  const navigationMethods = new Map<string, Set<string>>();
  const navigationFailures = new Map<string, string[]>();
  const requestEvidence = new Map<string, string[]>();
  const requestIds = new WeakMap<Request, number>();
  let nextRequestId = 1;
  const inFlight = new Set<Request>();
  const navigationRequests = new WeakSet<Request>();
  const recentRequestFailures = new Map<string, { at: number; details: string[] }>();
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
  const recordRequestEvidence = (path: string, event: string): void => {
    if (!SAFE_REQUEST_EVIDENCE_PATHS.has(path)) return;
    const entries = requestEvidence.get(path) ?? [];
    entries.push(event);
    requestEvidence.set(path, entries.slice(-8));
  };
  const pageOrigins = (): string => {
    const origins = new Set<string>();
    for (const frame of page.frames()) {
      try {
        const url = new URL(frame.url());
        if (url.protocol === "http:" || url.protocol === "https:") {
          origins.add(url.origin);
        }
      } catch {
        // about:blank and opaque documents do not establish an API origin.
      }
    }
    return [...origins].sort().join(", ") || "opaque or unavailable";
  };
  let mainFrameNavigationPending = false;

  page.on("request", (request) => {
    const requestId = webkit ? nextRequestId++ : 0;
    if (webkit) requestIds.set(request, requestId);
    const requestedPath = apiPath(request);
    if (requestedPath && SAFE_REQUEST_EVIDENCE_PATHS.has(requestedPath)) {
      const headers = request.headers();
      const targetOrigin = new URL(request.url()).origin;
      if (!webkit) {
        recordRequestEvidence(
          requestedPath,
          `${request.method()} started (target=${targetOrigin}; `
          + `origin=${headers.origin ?? "none"}; site=${headers["sec-fetch-site"] ?? "none"})`,
        );
      } else {
        let requestSource = "page";
        let frameOrigin = "unavailable";
        let redirectedFromPath = "none";
        try {
          if (request.serviceWorker()) requestSource = "service-worker";
        } catch {
          requestSource = "unknown";
        }
        try {
          frameOrigin = new URL(request.frame().url()).origin;
        } catch {
          // Service-worker requests do not have an owning page frame.
        }
        try {
          const redirectedFrom = request.redirectedFrom();
          if (redirectedFrom) redirectedFromPath = apiPath(redirectedFrom) ?? "other";
        } catch {
          redirectedFromPath = "unknown";
        }
        recordRequestEvidence(
          requestedPath,
          `#${requestId} at=${Date.now()} ${request.method()} started (target=${targetOrigin}; `
          + `origin=${headers.origin ?? "none"}; site=${headers["sec-fetch-site"] ?? "none"}; `
          + `source=${requestSource}; frame-origin=${frameOrigin}; `
          + `resource=${request.resourceType()}; navigation=${request.isNavigationRequest()}; `
          + `redirected-from=${redirectedFromPath})`,
        );
      }
    }
    if (
      request.isNavigationRequest()
      && request.frame() === page.mainFrame()
    ) {
      mainFrameNavigationPending = true;
      navigationPaths.clear();
      cancelledPaths.clear();
      cancelledReadPathCounts.clear();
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
        const methods = navigationMethods.get(path) ?? new Set<string>();
        methods.add(request.method());
        navigationMethods.set(path, methods);
      }
    }
    inFlight.add(request);
  });
  page.on("framenavigated", (frame) => {
    if (frame !== page.mainFrame()) return;
    mainFrameNavigationPending = false;
    try {
      const url = new URL(frame.url());
      if (url.protocol === "http:" || url.protocol === "https:") {
        successfulOrigins.add(url.origin);
      }
    } catch {
      // about:blank and opaque documents do not establish an API origin.
    }
  });
  page.on("response", (response) => {
    inFlight.delete(response.request());
    const path = apiPath(response.request());
    if (path && SAFE_REQUEST_EVIDENCE_PATHS.has(path)) {
      const requestHeaders = response.request().headers();
      const responseHeaders = response.headers();
      const targetOrigin = new URL(response.url()).origin;
      if (!webkit) {
        recordRequestEvidence(
          path,
          `${response.request().method()} response ${response.status()} `
          + `(target=${targetOrigin}; origin=${requestHeaders.origin ?? "none"}; `
          + `allow-origin=${responseHeaders["access-control-allow-origin"] ?? "none"}; `
          + `from-service-worker=${response.fromServiceWorker()})`,
        );
      } else {
        const responsePath = apiPath(response.request()) ?? "other";
        recordRequestEvidence(
          path,
          `#${requestIds.get(response.request()) ?? "unknown"} at=${Date.now()} `
          + `${response.request().method()} response ${response.status()} `
          + `(target=${targetOrigin}; origin=${requestHeaders.origin ?? "none"}; `
          + `allow-origin=${responseHeaders["access-control-allow-origin"] ?? "none"}; `
          + `response-path=${responsePath}; type=${responseHeaders["content-type"] ?? "none"}; `
          + `encoding=${responseHeaders["content-encoding"] ?? "none"}; `
          + `length=${responseHeaders["content-length"] ?? "none"}; `
          + `from-service-worker=${response.fromServiceWorker()})`,
        );
      }
    }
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
    if (path) {
      const safeFailure = failure && /^(?:Load request cancelled|net::ERR_ABORTED|net::ERR_CONNECTION_RESET|net::ERR_FAILED|net::ERR_BLOCKED_BY_CLIENT|net::ERR_TIMED_OUT|net::ERR_INTERNET_DISCONNECTED)$/u.test(failure)
        ? failure
        : "other";
      recordRequestEvidence(path, `${request.method()} failed (${safeFailure})`);
      const now = Date.now();
      const previous = recentRequestFailures.get(path);
      const details = previous && now - previous.at <= 1_000
        ? previous.details
        : [];
      details.push(`${request.method()} (${failure ?? "unknown"})`);
      recentRequestFailures.set(path, { at: now, details: details.slice(-4) });
      if (webkit && request.method() === "GET"
        && failure !== "Load request cancelled" && failure !== "net::ERR_ABORTED") {
        const matchingErrorIndex = pendingWebKitReadErrors.findIndex((pending) =>
          now - pending.at <= 1_000
          && cancelledDocumentMessage({
            webkit,
            text: pending.text,
            successfulOrigins,
            navigationPaths: new Set([path]),
            duringReload: false,
          }) === path);
        if (matchingErrorIndex >= 0) {
          const [pending] = pendingWebKitReadErrors.splice(matchingErrorIndex, 1);
          const errorIndex = errors.lastIndexOf(pending!.recorded);
          if (errorIndex >= 0) {
            errors[errorIndex] = `${pending!.recorded} [request failure: ${failure ?? "unknown"}]`;
          }
        }
      }
    }
    if (navigationRequests.has(request) && path) {
      const failures = navigationFailures.get(path) ?? [];
      failures.push(`${request.method()} (${failure ?? "unknown"})`);
      navigationFailures.set(path, failures);
    }
    if (failure !== "Load request cancelled" && failure !== "net::ERR_ABORTED") return;
    if (!path) return;
    cancelledPaths.add(path);
    // WebKit can emit the same access-control console message when a React
    // surface unmounts an in-flight GET, not only during a full document
    // navigation. Correlate only explicitly aborted reads on the exact
    // allow-listed path; writes remain subject to navigation evidence.
    if (request.method() === "GET") {
      const now = Date.now();
      const matchingErrorIndex = webkit
        ? pendingWebKitReadErrors.findIndex((pending) =>
          now - pending.at <= 1_000
          && cancelledDocumentMessage({
            webkit,
            text: pending.text,
            successfulOrigins,
            navigationPaths: new Set([path]),
            duringReload: false,
          }) === path)
        : -1;
      if (matchingErrorIndex >= 0) {
        const [pending] = pendingWebKitReadErrors.splice(matchingErrorIndex, 1);
        const errorIndex = errors.lastIndexOf(pending!.recorded);
        if (errorIndex >= 0) errors.splice(errorIndex, 1);
        classifiedPaths.push(path);
        return;
      }
      const previous = cancelledReadPathCounts.get(path);
      cancelledReadPathCounts.set(path, {
        count: (previous?.count ?? 0) + 1,
        lastAt: now,
      });
    }
  });
  page.on("pageerror", (error) => {
    const recentCancelledReadPaths = new Set(
      [...cancelledReadPathCounts]
        .filter(([, cancellation]) => Date.now() - cancellation.lastAt <= 1_000)
        .map(([path]) => path),
    );
    const path = cancelledDocumentMessage({
      webkit,
      text: error.message,
      successfulOrigins,
      navigationPaths: new Set([
        ...navigationPaths,
        ...recentCancelledReadPaths,
        ...[...recentRequestFailures]
          .filter(([, failure]) => Date.now() - failure.at <= 1_000)
          .map(([failedPath]) => failedPath),
      ]),
      duringReload: mainFrameNavigationPending,
    });
    const diagnosticPath = path ?? observedRequestEvidencePath({
      webkit,
      text: error.message,
      successfulOrigins,
    });
    const recentReadCancellation = path
      ? cancelledReadPathCounts.get(path)
      : undefined;
    const hasRecentReadCancellation = Boolean(
      recentReadCancellation
      && Date.now() - recentReadCancellation.lastAt <= 1_000
      && recentReadCancellation.count > 0,
    );
    if (
      path
      && (
        mainFrameNavigationPending
        ||
        hasRecentReadCancellation
        || (navigationPaths.has(path) && cancelledPaths.has(path))
      )
    ) {
      if (hasRecentReadCancellation && recentReadCancellation) {
        if (recentReadCancellation.count === 1) cancelledReadPathCounts.delete(path);
        else cancelledReadPathCounts.set(path, {
          ...recentReadCancellation,
          count: recentReadCancellation.count - 1,
        });
      }
      classifiedPaths.push(path);
    } else {
      const recentFailures = diagnosticPath && recentRequestFailures.get(diagnosticPath);
      const hasRecentFailure = Boolean(
        recentFailures && Date.now() - recentFailures.at <= 1_000,
      );
      const details = diagnosticPath
        ? ` [observed path: ${diagnosticPath}; page origins: ${pageOrigins()}; navigation pending: ${mainFrameNavigationPending}; navigation methods: ${[...(navigationMethods.get(diagnosticPath) ?? [])].join(", ") || "none"}; failed requests: ${[
          ...(navigationFailures.get(diagnosticPath) ?? []),
          ...(hasRecentFailure ? recentFailures!.details : []),
        ].join(", ") || "none"}]`
        : "";
      const stack = error.stack
        ?.split("\n")
        .slice(1, 4)
        .map((line) => line.trim())
        .join(" | ");
      const stackDetails = stack ? ` [stack: ${stack}]` : "";
      const recordedError = `${webkit ? `at=${Date.now()} ` : ""}${error.message}${details}${stackDetails}`;
      const observedRequests = diagnosticPath
        ? requestEvidence.get(diagnosticPath)?.join("; ") ?? "none observed"
        : undefined;
      const diagnosticError = observedRequests === undefined
        ? recordedError
        : `${recordedError} [same-path request evidence: ${observedRequests}]`;
      errors.push(diagnosticError);
      if (typeof page.evaluate === "function") {
        const errorIndex = errors.length - 1;
        void page.evaluate(() => {
          const target = window as typeof window & {
            __e2eApiFailureEvidence?: ApiFailureEvidence[];
            __e2eFetchRejectionEvidence?: FetchRejectionEvidence[];
            __e2eUnhandledRejectionEvidence?: UnhandledRejectionEvidence[];
          };
          return {
            apiFailures: target.__e2eApiFailureEvidence?.slice(-8) ?? [],
            fetchRejections: target.__e2eFetchRejectionEvidence?.slice(-8) ?? [],
            unhandledRejections: target.__e2eUnhandledRejectionEvidence?.slice(-8) ?? [],
          };
        }).then((evidence) => {
          if (errors[errorIndex] !== diagnosticError) return;
          if (
            !evidence.apiFailures.length
            && !evidence.fetchRejections.length
            && !evidence.unhandledRejections.length
          ) return;
          errors[errorIndex] = `${diagnosticError} [recent API failures: ${JSON.stringify(evidence)}]`;
        }).catch(() => {});
      }
      if (webkit && error.message.endsWith("due to access control checks.")) {
        // WebKit can emit its fetch error before Playwright reports the matching
        // request cancellation. Keep the error visible immediately; remove it
        // only if an explicit, same-path aborted GET arrives within one second.
        pendingWebKitReadErrors.push({
          text: error.message,
          recorded: diagnosticError,
          at: Date.now(),
        });
      }
    }
  });
}
