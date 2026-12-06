import type { Page } from "@playwright/test";
import { uniqueTestId } from "./isolation";
import { consumeWebKitUnloadTelemetryDiagnostic } from "./qc-date-code-browser-diagnostics.mjs";

/** Record a real unload boundary, including on an already-loaded fixture page. */
export async function observeWebKitUnloadTelemetry(
  page: Page,
  engine: string,
  successfulOrigins: Set<string>,
  onBoundary?: (boundary: { at: number; origin: string }) => void,
): Promise<(error: Error) => string | null> {
  if (engine !== "webkit") return () => null;
  const marker = uniqueTestId("webkit-unload");
  const context = {
    now: 0, pageHiddenAt: -Infinity, origin: "", successfulOrigins,
    paths: new Set<string>(),
  };
  page.on("console", (message) => {
    const prefix = `${marker} `;
    if (message.type() !== "debug" || !message.text().startsWith(prefix)) return;
    context.pageHiddenAt = Date.now();
    context.origin = message.text().slice(prefix.length);
    context.paths = new Set(["/api/incidents", "/api/field-checks/observations"]);
    onBoundary?.({ at: context.pageHiddenAt, origin: context.origin });
  });
  const install = (tag: string) => {
    let reported = false;
    const report = (event: Event) => {
      // Trace-only phase evidence. This distinct prefix must not rearm the
      // single-use classifier or make another path an expected diagnostic.
      console.debug(`${tag}:phase ${event.type}`);
      if (reported) return;
      reported = true;
      console.debug(`${tag} ${location.origin}`);
    };
    window.addEventListener("beforeunload", report, true);
    window.addEventListener("pagehide", report, true);
  };
  await page.addInitScript(install, marker);
  await page.evaluate(install, marker);
  return (error) => {
    context.now = Date.now();
    return consumeWebKitUnloadTelemetryDiagnostic(error, engine, context);
  };
}
