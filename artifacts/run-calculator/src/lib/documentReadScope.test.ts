import { expect, it, vi } from "vitest";
import { createDocumentReadScope } from "./documentReadScope";

it("invalidates an old async read chain before it can start a post-navigation request", async () => {
  const target = new EventTarget();
  const scope = createDocumentReadScope(target);
  const original = scope.signal();
  const startNextRead = vi.fn();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const chain = (async () => {
    await pending;
    if (!original.aborted) startNextRead();
  })();
  target.dispatchEvent(new Event("beforeunload"));
  release();
  await chain;
  expect(original.aborted).toBe(true);
  expect(startNextRead).not.toHaveBeenCalled();
  // A cancelled navigation does not strand the still-current page.
  const fresh = scope.signal();
  expect(fresh.aborted).toBe(false);
  expect(fresh).not.toBe(original);
  target.dispatchEvent(new Event("pagehide"));
  expect(fresh.aborted).toBe(true);
  expect(() => scope.signal()).toThrow("Document left");
  target.dispatchEvent(new Event("beforeunload"));
  expect(() => scope.signal()).toThrow("Document left");
  target.dispatchEvent(new Event("pageshow"));
  expect(scope.signal().aborted).toBe(false);
  scope.dispose();
  expect(() => scope.signal()).toThrow("Document left");
});
