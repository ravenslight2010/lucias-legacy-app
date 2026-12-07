import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { requestWorkerSkipWaiting } from "./pwaWorkerActivation";

describe("manual service worker activation request", () => {
  it("keeps newly installed updates waiting until the app sends an explicit request", () => {
    const source = readFileSync(
      resolve(process.cwd(), "src/service-worker.ts"),
      "utf8",
    );
    expect(source).not.toMatch(/addEventListener\(\s*["']install["'][\s\S]*?skipWaiting/u);
  });

  it("requests waiting-worker activation without extending the message event", async () => {
    let resolve!: (value: void) => void;
    const pending = new Promise<void>((done) => { resolve = done; });
    const skipWaiting = vi.fn(() => pending);
    const reportFailure = vi.fn();
    expect(requestWorkerSkipWaiting({ type: "SKIP_WAITING" }, skipWaiting, reportFailure)).toBe(true);
    expect(skipWaiting).toHaveBeenCalledOnce();
    expect(reportFailure).not.toHaveBeenCalled();
    resolve();
    await pending;
    await Promise.resolve();
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it("ignores other messages and reports asynchronous or synchronous request failures", async () => {
    const skipWaiting = vi.fn(() => Promise.resolve());
    const reportFailure = vi.fn();
    expect(requestWorkerSkipWaiting({ type: "UNRELATED" }, skipWaiting, reportFailure)).toBe(false);
    expect(requestWorkerSkipWaiting(null, skipWaiting, reportFailure)).toBe(false);
    expect(skipWaiting).not.toHaveBeenCalled();

    const rejection = new Error("activation request rejected");
    requestWorkerSkipWaiting({ type: "SKIP_WAITING" }, () => Promise.reject(rejection), reportFailure);
    await Promise.resolve();
    expect(reportFailure).toHaveBeenCalledWith(rejection);

    requestWorkerSkipWaiting({ type: "SKIP_WAITING" }, () => { throw rejection; }, reportFailure);
    expect(reportFailure).toHaveBeenCalledTimes(2);
  });
});
