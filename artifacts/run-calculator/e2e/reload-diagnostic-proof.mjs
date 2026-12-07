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
  const collector = { page, engine, events: [], navigating: false };
  const group = collectors.get(errors) ?? [];
  group.push(collector);
  collectors.set(errors, group);
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      collector.navigating = true;
    }
  });
  page.on("domcontentloaded", () => { collector.navigating = false; });
  page.on("pageerror", (error) => {
    const origin = new URL(page.url()).origin;
    const path = reloadNetworkPath(error, {
      engine, reloading: collector.navigating, origin, paths: [...readPaths.keys()],
    });
    if (path) {
      collector.events.push({ path, origin, readPath: readPaths.get(path) });
    } else {
      errors.push(formatError(error));
    }
  });
}

export async function verifyReloadDiagnostics(errors, testInfo) {
  for (const [index, collector] of (collectors.get(errors) ?? []).entries()) {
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
}
