import type { Page } from "@playwright/test";

export const WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE =
  "ResizeObserver loop completed with undelivered notifications.";

export function isWebKitResizeObserverLoopNotification(
  error: Pick<Error, "name" | "message">,
): boolean {
  return error.name === "" && error.message === WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE;
}

/** Diagnostic only: preserves native callbacks, errors and delivery timing. */
export async function observeWebKitResizeEvidence(page: Page): Promise<string[]> {
  const prefix = "__e2e-resize-observer-evidence__:";
  const evidence: string[] = [];
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith(prefix) && evidence.length < 4) {
      evidence.push(text.slice(prefix.length));
    }
  });
  await page.addInitScript(({ marker, loopMessage }) => {
    const NativeResizeObserver = window.ResizeObserver;
    if (!NativeResizeObserver) return;
    type Delivery = {
      at: number;
      targets: Array<{ tag: string; testId: string | null; width: number; height: number }>;
    };
    const observers: Array<{ created: string; deliveries: Delivery[] }> = [];
    let warnings = 0;
    window.ResizeObserver = class extends NativeResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        const record = {
          created: (new Error("ResizeObserver creation").stack ?? "").slice(0, 1800),
          deliveries: [] as Delivery[],
        };
        super((entries, observer) => {
          record.deliveries.push({
            at: performance.now(),
            targets: entries.slice(0, 4).map((entry) => ({
              tag: entry.target.tagName,
              testId: entry.target.getAttribute("data-testid"),
              width: entry.contentRect.width,
              height: entry.contentRect.height,
            })),
          });
          if (record.deliveries.length > 3) record.deliveries.shift();
          callback.call(observer, entries, observer);
        });
        observers.push(record);
        if (observers.length > 32) observers.shift();
      }
    };
    window.addEventListener("error", (event) => {
      if (event.message !== loopMessage) return;
      if (++warnings > 4) return;
      const now = performance.now();
      const recent = observers.filter((record) => {
        const last = record.deliveries.at(-1);
        return last && now - last.at <= 100;
      }).slice(-8);
      // Only element tags, test IDs, dimensions and creation stacks. Never form
      // values or text. Console evidence survives an old-document navigation.
      console.debug(marker + JSON.stringify({ at: now, warnings, observers: recent }));
    }, true);
  }, { marker: prefix, loopMessage: WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE });
  return evidence;
}
