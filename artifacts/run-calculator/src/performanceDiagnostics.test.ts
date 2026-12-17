import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearPerformanceDiagnostics,
  abortExpectedReadLifecycle,
  DIAGNOSTIC_INGESTION_TRANSPORTS,
  fetchDiagnosticIngestion,
  fetchWithDiagnostics,
  getMemoryDiagnostics,
  getPerformanceDiagnostics,
  installApiRequestInstrumentation,
  markExpectedAuthLifecycleCancellation,
  PERFORMANCE_BUDGETS,
  recordBrowserLoadTimings,
  recordDeferredStartup,
  recordMemorySample,
  recordPerformance,
} from "./performanceDiagnostics";

describe("calculator performance diagnostics", () => {
  afterEach(() => {
    clearPerformanceDiagnostics();
    vi.restoreAllMocks();
  });

  it("records only bounded, privacy-safe timing fields", () => {
    for (let i = 0; i < 50; i += 1) {
      recordPerformance(`tab:${i}`, i, "navigation");
    }
    const diagnostics = getPerformanceDiagnostics();
    expect(diagnostics).toHaveLength(40);
    expect(diagnostics[0]?.name).toBe("tab:10");
    expect(diagnostics[39]).toEqual({ name: "tab:49", durationMs: 49, kind: "navigation" });
    expect(Object.keys(diagnostics[0] ?? {}).sort()).toEqual(["durationMs", "kind", "name"]);
  });

  it("warns when a measured operation exceeds its documented budget", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    recordPerformance("initial-load", PERFORMANCE_BUDGETS.initialLoadMs + 1, "load");
    recordPerformance("tab:warehouse", PERFORMANCE_BUDGETS.tabTransitionMs + 1, "navigation");
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0]?.[1]).toMatchObject({ name: "initial-load", budgetMs: 1500 });
    expect(warn.mock.calls[1]?.[1]).toMatchObject({ name: "tab:warehouse", budgetMs: 250 });
  });

  it("records browser navigation milestones without retaining page data", () => {
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      {
        startTime: 0,
        domContentLoadedEventEnd: 125,
        loadEventEnd: 240,
      } as PerformanceNavigationTiming,
    ]);

    recordBrowserLoadTimings();

    expect(getPerformanceDiagnostics()).toEqual([
      {
        name: "browser:navigation-to-dom-content-loaded",
        durationMs: 125,
        kind: "load",
      },
      {
        name: "browser:navigation-to-load",
        durationMs: 240,
        kind: "load",
      },
    ]);
  });

  it("applies calculation and storage budgets", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    recordPerformance("live-calculation", PERFORMANCE_BUDGETS.calculationMs + 1, "calculation");
    recordPerformance("run-values-storage-scan", PERFORMANCE_BUDGETS.storageScanMs + 1, "storage");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("ignores invalid durations instead of polluting diagnostics", () => {
    recordPerformance("bad", Number.NaN, "load");
    recordPerformance("negative", -1, "navigation");
    expect(getPerformanceDiagnostics()).toEqual([]);
  });

  it("distinguishes intentionally deferred startup work from failed requests", () => {
    recordDeferredStartup("cycle-count-schedules");
    expect(getPerformanceDiagnostics()).toEqual([
      {
        name: "startup-deferred:cycle-count-schedules",
        durationMs: 0,
        kind: "deferred",
      },
    ]);
  });

  it("records API status without retaining query strings or payloads", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));

    await fetchWithDiagnostics("/api/inventory/items?customer=private-data", {
      method: "POST",
      body: JSON.stringify({ customer: "private-data" }),
    });

    expect(getPerformanceDiagnostics()).toEqual([
      expect.objectContaining({ name: "api:inventory:200", kind: "api" }),
    ]);
    expect(JSON.stringify(getPerformanceDiagnostics())).not.toContain("private-data");
  });

  it("records a sanitized network failure category and rethrows the original error", async () => {
    const failure = new TypeError("network failure");
    vi.stubGlobal("fetch", vi.fn(async () => { throw failure; }));

    await expect(fetchWithDiagnostics("/api/items?secret=private-data")).rejects.toBe(failure);

    expect(getPerformanceDiagnostics()).toEqual([
      expect.objectContaining({ name: "api-request-failure:other:transport_failure", kind: "api" }),
    ]);
    expect(JSON.stringify(getPerformanceDiagnostics())).not.toContain("private-data");
  });

  it("separates HTTP 500 from transport errors and keeps only safe request metadata", async () => {
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", vi.fn(async () => new Response("private response body", {
      status: 500,
      headers: { "x-correlation-id": "018f3a8b-1b2c-4d3e-8f90-123456789abc" },
    })));

    await fetchWithDiagnostics("/api/sync/private-record?customer=private-data");

    const detail = listener.mock.calls[0]?.[0] && (listener.mock.calls[0][0] as CustomEvent).detail;
    expect(detail).toMatchObject({
      operationCategory: "sync",
      requestRoute: "sync_other",
      requestOutcome: "http_server_error",
      httpStatus: 500,
      correlationId: "018f3a8b-1b2c-4d3e-8f90-123456789abc",
    });
    expect(detail).toHaveProperty("observedAt");
    expect(JSON.stringify(detail)).not.toMatch(/private-record|private-data|response body/);
    window.removeEventListener("app:api-failure", listener);
  });

  it("captures an allowlisted sync route and server reason code without response content", async () => {
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      error: "private message",
      reasonCode: "SYNC_PAYLOAD_TOO_LARGE",
      privateField: "private-data",
    }), {
      status: 400,
      headers: { "content-type": "application/json" },
    })));

    await fetchWithDiagnostics("/api/sync/today?today=private-date", { method: "PUT" });

    const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
    expect(detail).toMatchObject({
      operationCategory: "sync",
      requestRoute: "sync_today_write",
      requestOutcome: "http_client_error",
      httpStatus: 400,
      reasonCode: "SYNC_PAYLOAD_TOO_LARGE",
    });
    expect(JSON.stringify(detail)).not.toMatch(/private message|private-data|private-date/);
    window.removeEventListener("app:api-failure", listener);
  });

  it("reduces unrecognized sync validation responses to a fixed reason label", async () => {
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({
      reasonCode: "private-user-data",
    }), {
      status: 400,
      headers: { "content-type": "application/json" },
    })));

    await fetchWithDiagnostics("/api/sync/today", { method: "PUT" });

    const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
    expect(detail.requestRoute).toBe("sync_today_write");
    expect(detail.reasonCode).toBe("SYNC_VALIDATION_FAILED");
    expect(JSON.stringify(detail)).not.toContain("private-user-data");
    window.removeEventListener("app:api-failure", listener);
  });

  it("instruments unwrapped same-origin API fetches without changing the response", async () => {
    const previousWindowFetch = window.fetch;
    const previousGlobalFetch = globalThis.fetch;
    const nativeStub = vi.fn(async () => new Response("{}", { status: 401 }));
    window.fetch = nativeStub as unknown as typeof fetch;
    globalThis.fetch = window.fetch;
    const uninstall = installApiRequestInstrumentation();
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    try {
      const response = await window.fetch("/api/inventory/items/private-row?private=query");
      expect(response.status).toBe(401);
      expect(nativeStub).toHaveBeenCalledOnce();
      expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
        operationCategory: "inventory",
        requestOutcome: "authentication_rejected",
        httpStatus: 401,
      });
      expect(JSON.stringify((listener.mock.calls[0]?.[0] as CustomEvent).detail))
        .not.toMatch(/private-row|private=query/);
    } finally {
      uninstall();
      window.removeEventListener("app:api-failure", listener);
      window.fetch = previousWindowFetch;
      globalThis.fetch = previousGlobalFetch;
    }
  });

  it("classifies request and URL inputs across realms without relying on instanceof", async () => {
    const previousWindowFetch = window.fetch;
    const previousGlobalFetch = globalThis.fetch;
    const nativeStub = vi.fn(async () => new Response("{}", { status: 500 }));
    window.fetch = nativeStub as unknown as typeof fetch;
    globalThis.fetch = window.fetch;
    const uninstall = installApiRequestInstrumentation();
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    try {
      const crossRealmRequest = {
        url: "/api/sync/today?private=query",
        method: "PUT",
      } as unknown as RequestInfo;
      await window.fetch(crossRealmRequest);
      expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
        operationCategory: "sync",
        requestRoute: "sync_today_write",
        requestOutcome: "http_server_error",
      });

      const crossRealmUrl = {
        href: "/api/inventory/items?private=query",
      } as unknown as URL;
      await window.fetch(crossRealmUrl);
      expect((listener.mock.calls[1]?.[0] as CustomEvent).detail).toMatchObject({
        operationCategory: "inventory",
        requestOutcome: "http_server_error",
      });
      expect(JSON.stringify(listener.mock.calls.map(([event]) => (event as CustomEvent).detail)))
        .not.toContain("private=query");
    } finally {
      uninstall();
      window.removeEventListener("app:api-failure", listener);
      window.fetch = previousWindowFetch;
      globalThis.fetch = previousGlobalFetch;
    }
  });

  it("does not invent a server reference for a request that failed before a response", async () => {
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("Failed to fetch"); }));

    await expect(fetchWithDiagnostics("/api/inventory/items/secret-id?token=secret")).rejects.toThrow();

    const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
    expect(detail).toMatchObject({
      operationCategory: "inventory",
      requestOutcome: "transport_failure",
      connectivity: "online",
    });
    expect(detail).not.toHaveProperty("correlationId");
    expect(JSON.stringify(detail)).not.toMatch(/secret-id|token|secret/);
    window.removeEventListener("app:api-failure", listener);
  });

  it("distinguishes explicit cancellation from timeout", async () => {
    const listener = vi.fn();
    const controller = new AbortController();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init?.signal?.reason));
      })) as unknown as typeof fetch);

    const request = fetchWithDiagnostics("/api/sync/today", { signal: controller.signal });
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
    expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
      operationCategory: "sync",
      requestOutcome: "cancelled",
      requestMethod: "GET",
    });
    window.removeEventListener("app:api-failure", listener);
  });

  it.each([
    ["/api/sync/today?today=private&snapshot=private", "GET", true],
    ["/api/sync/operational-intents/cursor?after=0", "GET", true],
    ["/api/reports/operational-view?date=private", "GET", true],
    ["/api/factory-data", "GET", true],
    ["/api/factory-data/operational", "GET", true],
    ["/api/factory-data", "PUT", false],
    ["/api/factory-data/operational", "POST", false],
    ["/api/sync/today", "PUT", false],
    ["/api/sync/operational-intents/cursor", "POST", false],
    ["/api/inventory", "GET", false],
  ] as const)("classifies known read cleanup only: %s %s", async (url, method, expected) => {
    const listener = vi.fn();
    const controller = new AbortController();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", vi.fn((_url, init) => new Promise<Response>((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
    })));
    try {
      const request = fetchWithDiagnostics(url, { method, signal: controller.signal });
      abortExpectedReadLifecycle(controller);
      await expect(request).rejects.toMatchObject({ name: "AbortError" });
      const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
      expect(detail.requestOutcome).toBe("cancelled");
      expect(detail.cancellationClassification).toBe(expected ? "expected_read_lifecycle" : undefined);
      expect(JSON.stringify(detail)).not.toContain("private");
    } finally {
      window.removeEventListener("app:api-failure", listener);
    }
  });

  it.each(["/api/factory-data", "/api/factory-data/operational"])(
    "keeps an unclassified directory-read cancellation visible: %s", async (url) => {
      const listener = vi.fn();
      const controller = new AbortController();
      window.addEventListener("app:api-failure", listener);
      vi.stubGlobal("fetch", vi.fn((_url, init) => new Promise<Response>((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(init.signal.reason), { once: true });
      })));
      try {
        const request = fetchWithDiagnostics(url, { signal: controller.signal });
        controller.abort();
        await expect(request).rejects.toMatchObject({ name: "AbortError" });
        const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
        expect(detail.requestOutcome).toBe("cancelled");
        expect(detail.cancellationClassification).toBeUndefined();
      } finally {
        window.removeEventListener("app:api-failure", listener);
      }
    },
  );

  it.each([
    "/api/sync/operational-intents/cursor",
    "/api/factory-data",
    "/api/factory-data/operational",
  ])("does not turn an expired read deadline into expected cleanup: %s", async (url) => {
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    const controller = new AbortController();
    controller.abort(new DOMException("deadline", "TimeoutError"));
    abortExpectedReadLifecycle(controller);
    vi.stubGlobal("fetch", vi.fn(async () => { throw controller.signal.reason; }));
    try {
      await expect(fetchWithDiagnostics(url, {
        signal: controller.signal,
      })).rejects.toMatchObject({ name: "TimeoutError" });
      expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({ requestOutcome: "timeout" });
      expect((listener.mock.calls[0]?.[0] as CustomEvent).detail.cancellationClassification).toBeUndefined();
    } finally {
      window.removeEventListener("app:api-failure", listener);
    }
  });

  it("labels only explicitly marked auth lifecycle aborts and keeps them bounded", async () => {
    const listener = vi.fn();
    const controller = new AbortController();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init?.signal?.reason), { once: true });
      })) as unknown as typeof fetch);

    const request = fetchWithDiagnostics("/api/me?private=query", { signal: controller.signal });
    markExpectedAuthLifecycleCancellation(controller.signal);
    controller.abort(new DOMException("private abort text", "AbortError"));
    await expect(request).rejects.toMatchObject({ name: "AbortError" });

    const detail = (listener.mock.calls[0]?.[0] as CustomEvent).detail;
    expect(detail).toMatchObject({
      operationCategory: "authentication",
      requestRoute: "authentication",
      requestOutcome: "cancelled",
      cancellationClassification: "expected_auth_lifecycle",
    });
    expect(JSON.stringify(detail)).not.toMatch(/private|query/);
    window.removeEventListener("app:api-failure", listener);
  });

  it("classifies an auth-probe deadline as timeout and keeps an HTTP 401 as authentication rejection", async () => {
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.signal?.aborted) throw init.signal.reason;
      return new Response("{}", { status: 401 });
    }));

    const timeoutController = new AbortController();
    timeoutController.abort(new DOMException("private timeout text", "TimeoutError"));
    await expect(
      fetchWithDiagnostics("/api/me", { signal: timeoutController.signal }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
    await fetchWithDiagnostics("/api/me");

    expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
      operationCategory: "authentication",
      requestOutcome: "timeout",
    });
    expect((listener.mock.calls[1]?.[0] as CustomEvent).detail).toMatchObject({
      operationCategory: "authentication",
      requestOutcome: "authentication_rejected",
      httpStatus: 401,
    });
    expect(JSON.stringify(listener.mock.calls)).not.toContain("private timeout text");
    window.removeEventListener("app:api-failure", listener);
  });

  it("measures how long the page was hidden during a failed request", async () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    const oldVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    window.addEventListener("app:api-failure", listener);
    try {
      let rejectFetch: ((error: unknown) => void) | undefined;
      vi.stubGlobal("fetch", ((_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          rejectFetch = reject;
          init?.signal?.addEventListener("abort", () => reject(init?.signal?.reason));
        })) as unknown as typeof fetch);
      // A write is never replayed, so the single attempt's timing is exact.
      const request = fetchWithDiagnostics("/api/sync/today", { method: "PUT", body: "{}" });
      const rejection = expect(request).rejects.toThrow("network");
      await vi.advanceTimersByTimeAsync(1_000);
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(25_000);
      Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(500);
      rejectFetch?.(new TypeError("network"));
      await rejection;
      expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
        requestRoute: "sync_today_write",
        requestOutcome: "transport_failure",
        elapsedMs: 26_500,
        backgroundObserved: true,
        backgroundMs: 25_000,
      });
    } finally {
      window.removeEventListener("app:api-failure", listener);
      if (oldVisibility) Object.defineProperty(document, "visibilityState", oldVisibility);
      else Reflect.deleteProperty(document, "visibilityState");
      vi.useRealTimers();
    }
  });

  it("bounds an unsignalled read and records hidden/resumed involvement without server timing claims", async () => {
    vi.useFakeTimers();
    const listener = vi.fn();
    const oldVisibility = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let resolveFetch: ((response: Response) => void) | undefined;
    window.addEventListener("app:api-failure", listener);
    vi.stubGlobal("fetch", ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((resolve, reject) => {
        resolveFetch = resolve;
        init?.signal?.addEventListener("abort", () => reject(init?.signal?.reason));
      })) as unknown as typeof fetch);
    const request = fetchWithDiagnostics("/api/inventory/items");
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
    resolveFetch?.(new Response("{}", { status: 500 }));
    expect((await request).status).toBe(500);
    expect((listener.mock.calls[0]?.[0] as CustomEvent).detail).toMatchObject({
      operationCategory: "inventory",
      backgroundObserved: true,
    });

    vi.stubGlobal("fetch", ((_url: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init?.signal?.reason));
      })) as unknown as typeof fetch);
    const timeoutRequest = fetchWithDiagnostics("/api/inventory/items");
    const timeoutRejection = expect(timeoutRequest).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(30_000);
    await timeoutRejection;
    expect((listener.mock.calls[1]?.[0] as CustomEvent).detail).toMatchObject({
      operationCategory: "inventory",
      requestOutcome: "timeout",
      elapsedMs: 30_000,
    });
    window.removeEventListener("app:api-failure", listener);
    if (oldVisibility) Object.defineProperty(document, "visibilityState", oldVisibility);
    else delete (document as Document & { visibilityState?: DocumentVisibilityState }).visibilityState;
    vi.useRealTimers();
  });

  it("retries an unsignalled read once after a background transport failure, without creating a crash report", async () => {
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    let rejectFirst!: (error: unknown) => void;
    const send = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((_, reject) => { rejectFirst = reject; }))
      .mockResolvedValueOnce(new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", send);
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    try {
      const pending = fetchWithDiagnostics("/api/inventory/items");
      visibility = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
      visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      rejectFirst(new TypeError("Failed to fetch"));
      expect((await pending).status).toBe(200);
      expect(send).toHaveBeenCalledTimes(2);
      expect(send.mock.calls[0][1].signal).not.toBe(send.mock.calls[1][1].signal);
      expect(listener).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener("app:api-failure", listener);
    }
  });

  it("reports a failed wake retry once with its retry count", async () => {
    let visibility: DocumentVisibilityState = "hidden";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    let rejectFirst!: (error: unknown) => void;
    const send = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((_, reject) => { rejectFirst = reject; }))
      .mockRejectedValue(new TypeError("Failed again"));
    vi.stubGlobal("fetch", send);
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    try {
      const pending = fetchWithDiagnostics("/api/inventory/items");
      visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      rejectFirst(new TypeError("Failed to fetch"));
      await expect(pending).rejects.toThrow("Failed again");
      expect(send).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenCalledTimes(1);
      expect((listener.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
        retryCount: 1, backgroundObserved: true, requestOutcome: "transport_failure",
      });
    } finally {
      window.removeEventListener("app:api-failure", listener);
    }
  });

  it("gives a resumed read one fresh timeout and never a third attempt", async () => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = "hidden";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    const listener = vi.fn();
    window.addEventListener("app:api-failure", listener);
    const send = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      }));
    vi.stubGlobal("fetch", send);
    try {
      const pending = fetchWithDiagnostics("/api/inventory/items");
      const rejected = expect(pending).rejects.toMatchObject({ name: "TimeoutError" });
      visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      await vi.advanceTimersByTimeAsync(30_000);
      expect(send).toHaveBeenCalledTimes(2);
      expect(listener).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(30_000);
      await rejected;
      expect(send).toHaveBeenCalledTimes(2);
      expect(listener).toHaveBeenCalledTimes(1);
      expect((listener.mock.calls[0][0] as CustomEvent).detail).toMatchObject({
        retryCount: 1, requestOutcome: "timeout",
      });
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      window.removeEventListener("app:api-failure", listener);
      vi.useRealTimers();
    }
  });

  it.each(["PUT", "POST", "GET-hidden", "GET-caller", "GET-offline", "GET-cancelled"])(
    "does not replay %s after a background failure",
    async (scenario) => {
      let visibility: DocumentVisibilityState = "hidden";
      vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
      vi.spyOn(navigator, "onLine", "get").mockReturnValue(scenario !== "GET-offline");
      let rejectFirst!: (error: unknown) => void;
      const send = vi.fn(() => new Promise<Response>((_, reject) => { rejectFirst = reject; }));
      vi.stubGlobal("fetch", send);
      const pending = fetchWithDiagnostics("/api/inventory/items", {
        method: scenario === "PUT" || scenario === "POST" ? scenario : "GET",
        ...(scenario === "GET-caller" ? { signal: new AbortController().signal } : {}),
      });
      if (scenario !== "GET-hidden") visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      rejectFirst(scenario === "GET-cancelled"
        ? new DOMException("Cancelled", "AbortError")
        : new TypeError("Failed to fetch"));
      await expect(pending).rejects.toThrow();
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["TimeoutError", "timeout"],
    ["AbortError", "cancelled"],
  ] as const)("classifies %s separately without retaining reasons", async (name, outcome) => {
    const failure = new DOMException("private cancellation reason", name);
    vi.stubGlobal("fetch", vi.fn(async () => { throw failure; }));
    await expect(fetchWithDiagnostics("/api/items?private=query")).rejects.toBe(failure);
    expect(getPerformanceDiagnostics()).toEqual([
      expect.objectContaining({ name: `api-request-failure:other:${outcome}`, kind: "api" }),
    ]);
    expect(JSON.stringify(getPerformanceDiagnostics())).not.toContain("private");
  });

  it("declares a delivery-failure instrumentation policy for every known diagnostic transport", () => {
    expect(Object.values(DIAGNOSTIC_INGESTION_TRANSPORTS)).toEqual([
      {
        path: "/api/field-checks/observations",
        instrumentDeliveryFailures: false,
      },
      {
        path: "/api/field-checks/hardware-confirmations",
        instrumentDeliveryFailures: false,
      },
      {
        path: "/api/incidents",
        instrumentDeliveryFailures: false,
      },
    ]);
  });

  it.each(Object.entries(DIAGNOSTIC_INGESTION_TRANSPORTS))(
    "does not recursively observe diagnostic delivery failures for %s",
    async (transportName) => {
      const failure = new TypeError("network failure");
      vi.stubGlobal("fetch", vi.fn(async () => { throw failure; }));

      await expect(
        fetchDiagnosticIngestion(transportName as keyof typeof DIAGNOSTIC_INGESTION_TRANSPORTS),
      ).rejects.toBe(failure);

      expect(getPerformanceDiagnostics()).toEqual([]);
    },
  );

  it("rejects omitted or unregistered diagnostic transport policies at the type boundary", () => {
    // @ts-expect-error Diagnostic ingestion always requires a registered transport name.
    const missingPolicy = () => fetchDiagnosticIngestion();
    // @ts-expect-error Unknown diagnostic transports must be added to the reviewed registry first.
    const unknownPolicy = () => fetchDiagnosticIngestion("new-diagnostic-endpoint");

    expect([missingPolicy, unknownPolicy]).toHaveLength(2);
  });

  it("records bounded heap samples only when the browser exposes heap metrics", () => {
    Object.defineProperty(performance, "memory", {
      configurable: true,
      value: { usedJSHeapSize: 1_024, totalJSHeapSize: 2_048 },
    });
    for (let index = 0; index < 45; index += 1) recordMemorySample(`sample:${index}`);

    expect(getMemoryDiagnostics()).toHaveLength(40);
    expect(getMemoryDiagnostics()[0]).toEqual({
      name: "sample:5",
      usedHeapBytes: 1_024,
      totalHeapBytes: 2_048,
    });
  });
});
