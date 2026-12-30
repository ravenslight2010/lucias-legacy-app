import { afterEach, expect, it, vi } from "vitest";
import type { Page } from "@playwright/test";
import {
  isWebKitResizeObserverLoopNotification,
  observeWebKitResizeEvidence,
  WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE,
} from "../../e2e/webkit-resize-observer-evidence";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("records bounded resize evidence without swallowing callbacks or browser errors", async () => {
  let deliver!: ResizeObserverCallback;
  let browserError!: (event: { message: string; preventDefault: () => void }) => void;
  let consoleMessage!: (message: { text: () => string }) => void;
  class NativeObserver {
    constructor(callback: ResizeObserverCallback) { deliver = callback; }
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const fakeWindow = {
    ResizeObserver: NativeObserver,
    addEventListener: vi.fn((_name, handler) => { browserError = handler; }),
  };
  vi.stubGlobal("window", fakeWindow);
  const page = {
    on: vi.fn((_name, handler) => { consoleMessage = handler; }),
    addInitScript: vi.fn(async (
      script: string | ((argument: unknown) => void),
      argument: unknown,
    ) => {
      const body = typeof script === "string"
        ? script
        : `(${script.toString()})(${JSON.stringify(argument)});`;
      const executeSerializedInitScript = new Function(
        "window",
        "performance",
        "console",
        body,
      ) as (
        windowValue: typeof fakeWindow,
        performanceValue: { now: () => number },
        consoleValue: { debug: (message: string) => void },
      ) => void;
      executeSerializedInitScript(
        fakeWindow,
        { now: () => 123 },
        {
          debug: (message) => consoleMessage({ text: () => String(message) }),
        },
      );
    }),
  } as unknown as Page;

  const evidence = await observeWebKitResizeEvidence(page);
  const callback = vi.fn();
  const observer = new fakeWindow.ResizeObserver(callback);
  expect(observer).toBeInstanceOf(NativeObserver);
  const entries = [{
    target: {
      tagName: "DIV", getAttribute: () => "report-control",
      value: "private-form-value", textContent: "private-form-text",
    },
    contentRect: { width: 12, height: 34 },
  }] as unknown as ResizeObserverEntry[];
  deliver(entries, observer);
  expect(callback).toHaveBeenCalledWith(entries, observer);
  expect(callback.mock.contexts[0]).toBe(observer);
  callback.mockImplementationOnce(() => { throw new Error("real callback failure"); });
  expect(() => deliver(entries, observer)).toThrow("real callback failure");

  const event = {
    message: "ResizeObserver loop completed with undelivered notifications.",
    preventDefault: vi.fn(),
  };
  for (let index = 0; index < 8; index++) browserError(event);
  expect(event.preventDefault).not.toHaveBeenCalled();
  expect(evidence).toHaveLength(4);
  const recorded = JSON.parse(evidence[0]);
  expect(recorded.observers[0].deliveries[0].targets[0])
    .toEqual({ tag: "DIV", testId: "report-control", width: 12, height: 34 });
  expect(evidence.join("")).not.toContain("private-form-value");
  expect(evidence.join("")).not.toContain("private-form-text");
});

it("recognizes only the native WebKit resize-loop notification", () => {
  expect(isWebKitResizeObserverLoopNotification({
    name: "",
    message: WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE,
  })).toBe(true);
  expect(isWebKitResizeObserverLoopNotification({
    name: "Error",
    message: WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE,
  })).toBe(false);
  expect(isWebKitResizeObserverLoopNotification({
    name: "",
    message: "ResizeObserver callback failed.",
  })).toBe(false);
});
