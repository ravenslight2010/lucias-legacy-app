import { reloadNetworkPath } from "./field-check-browser-diagnostics.mjs";

const collectors = new WeakMap();

/**
 * WPE's javascript-source network console messages are projected as pageerror
 * by Playwright. Retain only the exact observed shape during real document
 * navigation, separately from JS exceptions. Call verifyReloadDiagnostics
 * before asserting the original error array: every classified route must
 * succeed as a fresh browser fetch, not an APIRequestContext request.
 */
export function trackPageErrorsWithReloadProof(
  page, errors, testInfo, paths, formatError = (error) => error.message,
) {
  const engine = testInfo.project.use.browserName
    ?? testInfo.project.use.defaultBrowserType ?? "chromium";
  const readPaths = new Map(paths.map((entry) => typeof entry === "string"
    ? [entry, entry] : [entry.path, entry.readPath]));
  const evidencePaths = new Set([
    ...readPaths.keys(),
    "/api/sync/events",
    "/api/sync/today",
    "/api/applicator-batch-evidence",
    "/api/factory-data/operational",
    "/api/brand-profiles",
    "/api/die-types",
    "/api/supervisor-pin",
    "/app-build.json",
  ]);
  const collector = {
    page,
    engine,
    events: [],
    failures: new Map(),
    unclassifiedNetworkErrors: [],
    requestEvidence: [],
    inFlightPaths: new Map(),
    navigationPaths: new Set(),
    navigating: false,
  };
  const group = collectors.get(errors) ?? [];
  group.push(collector);
  collectors.set(errors, group);
  page.on("request", (request) => {
    let pathname;
    try {
      pathname = new URL(request.url()).pathname;
    } catch {
      pathname = null;
    }
    if (pathname && evidencePaths.has(pathname)) {
      collector.requestEvidence.push(`${request.method()} ${pathname} started`);
      collector.requestEvidence = collector.requestEvidence.slice(-100);
    }
    if (pathname && readPaths.has(pathname)) {
      collector.inFlightPaths.set(request, pathname);
    }
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      collector.navigationPaths = new Set(collector.inFlightPaths.values());
      collector.navigating = true;
    }
  });
  page.on("response", (response) => {
    let pathname;
    try {
      pathname = new URL(response.url()).pathname;
    } catch {
      pathname = null;
    }
    if (pathname && evidencePaths.has(pathname)) {
      collector.requestEvidence.push(
        `${response.request().method()} ${pathname} response ${response.status()}`,
      );
      collector.requestEvidence = collector.requestEvidence.slice(-100);
    }
  });
  page.on("requestfinished", (request) => {
    collector.inFlightPaths.delete(request);
  });
  page.on("requestfailed", (request) => {
    let pathname;
    try {
      pathname = new URL(request.url()).pathname;
    } catch {
      return;
    }
    const failure = `${request.method()} (${request.failure()?.errorText ?? "unknown"})`;
    if (evidencePaths.has(pathname)) {
      const rawFailure = request.failure()?.errorText;
      const safeFailure = rawFailure && /^(?:Load request cancelled|net::ERR_ABORTED|net::ERR_CONNECTION_RESET|net::ERR_FAILED|net::ERR_BLOCKED_BY_CLIENT|net::ERR_TIMED_OUT|net::ERR_INTERNET_DISCONNECTED)$/u.test(rawFailure)
        ? rawFailure
        : "other";
      collector.requestEvidence.push(
        `${request.method()} ${pathname} failed (${safeFailure})`,
      );
      collector.requestEvidence = collector.requestEvidence.slice(-100);
    }
    const recent = collector.failures.get(pathname) ?? [];
    recent.push({ at: Date.now(), detail: failure });
    collector.failures.set(pathname, recent.slice(-4));
    collector.inFlightPaths.delete(request);
    const errorIndex = errors.findLastIndex((entry) => entry.includes(pathname));
    if (errorIndex >= 0) {
      errors[errorIndex] = `${errors[errorIndex]} [failed requests: ${failure}]`;
    }
  });
  page.on("domcontentloaded", () => { collector.navigating = false; });
  page.on("pageerror", (error) => {
    const origin = new URL(page.url()).origin;
    const path = reloadNetworkPath(error, {
      engine,
      reloading: collector.navigating || collector.navigationPaths.size > 0,
      origin,
      paths: [...readPaths.keys()],
    });
    if (path && (collector.navigating || collector.navigationPaths.has(path))) {
      collector.events.push({ path, origin, readPath: readPaths.get(path) });
      collector.navigationPaths.delete(path);
    } else {
      let errorText = formatError(error);
      const failurePath = [...collector.failures.keys()]
        .find((pathname) => error.message.includes(pathname));
      const recentFailures = failurePath
        ? (collector.failures.get(failurePath) ?? [])
          .filter((failure) => Date.now() - failure.at <= 5_000)
        : [];
      const path = error.message.match(/(\/api\/[^?\s]+)/)?.[1] ?? null;
      if (path) {
        const protocol = error.name.startsWith("Fetch API cannot load ")
          ? error.name.slice("Fetch API cannot load ".length)
          : null;
        const host = error.message.match(/\/([^/\s]+:\d+)\/api\//)?.[1] ?? null;
        let pageOrigin = null;
        try {
          pageOrigin = new URL(page.url()).origin;
        } catch {
          // A navigation may have failed before a document origin was available.
        }
        collector.unclassifiedNetworkErrors.push({
          path,
          pageOrigin,
          requestOrigin: protocol && host ? `${protocol}://${host}` : null,
          errorName: error.name,
          accessControlSuffix: error.message.endsWith(" due to access control checks."),
          duringNavigation: collector.navigating,
          recentFailures: recentFailures.map(({ detail }) => detail),
        });
      }
      if (recentFailures.length) {
        errorText = `${errorText} [failed requests: ${recentFailures.map((failure) => failure.detail).join(", ")}]`;
      }
      errors.push(errorText);
    }
  });
}

export async function verifyReloadDiagnostics(errors, testInfo) {
  const groupedCollectors = collectors.get(errors) ?? [];
  for (const [index, collector] of groupedCollectors.entries()) {
    if (collector.events.length === 0) continue;
    const routes = [...new Map(collector.events.map((event) =>
      [`${event.origin}${event.readPath}`, event])).values()];
    let proof = [];
    let verified = false;
    try {
      proof = await collector.page.evaluate(async (routes) => {
        return Promise.all(routes.map(async ({ readPath: path, origin }) => {
          if (location.origin !== origin || new URL(path, origin).origin !== origin) {
            throw new Error("Cannot verify a reload diagnostic after an origin change");
          }
          const response = await fetch(path, {
            cache: "no-store", credentials: "same-origin",
          });
          if (!response.ok || !response.headers.get("content-type")?.includes("application/json")) {
            throw new Error(`Fresh browser read failed for ${path}: HTTP ${response.status}`);
          }
          await response.json();
          return { path, status: response.status, json: true };
        }));
      }, routes);
      verified = true;
    } finally {
      await testInfo.attach(`reload-network-diagnostics-${index}.json`, {
        contentType: "application/json",
        body: Buffer.from(JSON.stringify({
          engine: collector.engine,
          classification: "native network console during document navigation",
          events: collector.events.map(({ path }) => ({ path })),
          verified,
          freshBrowserReadProof: proof,
        }, null, 2)),
      });
    }
  }
  for (const [index, collector] of groupedCollectors.entries()) {
    if (
      collector.engine !== "webkit"
      || collector.unclassifiedNetworkErrors.length === 0
    ) continue;
    await testInfo.attach(`reload-unclassified-network-${index}.json`, {
      contentType: "application/json",
      body: Buffer.from(JSON.stringify({
        engine: collector.engine,
        events: collector.unclassifiedNetworkErrors,
          requestEvidence: collector.requestEvidence,
        queryValues: "omitted",
      }, null, 2)),
    });
  }
}
