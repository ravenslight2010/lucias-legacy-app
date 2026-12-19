import type { Page, TestInfo } from "@playwright/test";

/** Read-only evidence for disposable visual fixtures; never inspect auth keys. */
export async function observeVisualRunWrites(page: Page): Promise<void> {
  if (page.context().browser()?.browserType().name() !== "webkit") return;
  await page.addInitScript(() => {
    type Difference = { path: string; before: unknown; after: unknown };
    type Entry = { at: number; differences: Difference[]; stack: string[] };
    const state = window as unknown as { __visualRunWriteDiffs: Entry[] };
    state.__visualRunWriteDiffs = [];
    function differences(before: unknown, after: unknown, path = ""): Difference[] {
      if (before === after) return [];
      if (before && after && typeof before === "object" && typeof after === "object") {
        const left = before as Record<string, unknown>;
        const right = after as Record<string, unknown>;
        return [...new Set([...Object.keys(left), ...Object.keys(right)])].sort()
          .flatMap((key) => differences(left[key], right[key], `${path}.${key}`)).slice(0, 12);
      }
      const bounded = (value: unknown) => {
        if (typeof value === "string") return value.slice(0, 100);
        if (value && typeof value === "object") return { keys: Object.keys(value).slice(0, 12) };
        return value === undefined ? "[absent]" : value;
      };
      return [{ path, before: bounded(before), after: bounded(after) }];
    }
    const original = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string): void {
      if (this === window.localStorage && key.includes("run-calc-run-")) {
        try {
          state.__visualRunWriteDiffs.push({
            at: performance.now(),
            differences: differences(JSON.parse(this.getItem(key) ?? "null"), JSON.parse(value)),
            stack: (new Error().stack ?? "").split("\n").slice(1, 7),
          });
          state.__visualRunWriteDiffs = state.__visualRunWriteDiffs.slice(-30);
        } catch {
          // Evidence must not change storage semantics or suppress its errors.
        }
      }
      original.call(this, key, value);
    };
  });
}

export async function attachVisualRunWrites(page: Page, info: TestInfo): Promise<void> {
  if (info.status === info.expectedStatus) return;
  const evidence = await page.evaluate(() =>
    (window as unknown as { __visualRunWriteDiffs?: unknown }).__visualRunWriteDiffs
      ?? { unavailable: true }).catch(() => ({ unavailable: true }));
  await info.attach("disposable-run-value-write-differences", {
    body: Buffer.from(JSON.stringify(evidence, null, 2)),
    contentType: "application/json",
  });
}
