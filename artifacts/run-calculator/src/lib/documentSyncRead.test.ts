import { afterEach, expect, it, vi } from "vitest";
import {
  fetchAndConsumeDocumentReadWithTimeout, fetchAndConsumeWithTimeout,
} from "../fetchWithTimeout";
import { isExpectedLifecycleCancellation, type ApiFailureEvent } from "../performanceDiagnostics";

const url = "/api/sync/today?today=2026-12-05&snapshot=synthetic";
const consume = (response: Response) => response.text();

afterEach(() => {
  window.dispatchEvent(new Event("pageshow"));
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("cancels a document-owned recovery GET at navigation intent without labelling it a failed save", async () => {
  const events: ApiFailureEvent[] = [];
  const record = (event: Event) => events.push((event as CustomEvent<ApiFailureEvent>).detail);
  window.addEventListener("app:api-failure", record);
  const fetcher = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  vi.stubGlobal("fetch", fetcher);
  try {
    const pending = fetchAndConsumeDocumentReadWithTimeout(url, {}, 10_000, consume);
    const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    window.dispatchEvent(new Event("beforeunload"));
    await rejection;
    expect(events).toHaveLength(1);
    expect(isExpectedLifecycleCancellation(events[0])).toBe(true);
    expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(true);

    // Cancelled navigation does not retire a still-current document.
    fetcher.mockResolvedValueOnce(new Response("current"));
    await expect(fetchAndConsumeDocumentReadWithTimeout(url, {}, 10_000, consume)).resolves.toBe("current");
    window.dispatchEvent(new Event("pagehide"));
    await expect(fetchAndConsumeDocumentReadWithTimeout(url, {}, 10_000, consume)).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event("pageshow"));
    fetcher.mockResolvedValueOnce(new Response("fresh"));
    await expect(fetchAndConsumeDocumentReadWithTimeout(url, {}, 10_000, consume)).resolves.toBe("fresh");
  } finally {
    window.removeEventListener("app:api-failure", record);
  }
});

it("cancels response-body consumption at exit and never adopts its late result", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("body")));
  let started!: () => void;
  const consuming = new Promise<void>((resolve) => { started = resolve; });
  let release!: (value: string) => void;
  const body = new Promise<string>((resolve) => { release = resolve; });
  const pending = fetchAndConsumeDocumentReadWithTimeout(url, {}, 10_000, async (_res, signal) => {
    expect(signal.aborted).toBe(false);
    started();
    return body;
  });
  const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await consuming;
  window.dispatchEvent(new Event("pagehide"));
  await rejection;
  release("late");
});

it("does not cancel an independent durable write when the document leaves", async () => {
  let resolve!: (value: Response) => void;
  const fetcher = vi.fn<typeof fetch>(() => new Promise((done) => { resolve = done; }));
  vi.stubGlobal("fetch", fetcher);
  const pending = fetchAndConsumeWithTimeout("/api/sync/today", {
    method: "PUT", body: "{}", keepalive: true,
  }, 10_000, consume);
  window.dispatchEvent(new Event("beforeunload"));
  window.dispatchEvent(new Event("pagehide"));
  expect(fetcher.mock.calls[0][1]?.signal?.aborted).toBe(false);
  expect(fetcher.mock.calls[0][1]?.keepalive).toBe(true);
  resolve(new Response("accepted"));
  await expect(pending).resolves.toBe("accepted");
});

it("keeps deadlines and unowned caller cancellations reportable", async () => {
  vi.useFakeTimers();
  const events: ApiFailureEvent[] = [];
  const record = (event: Event) => events.push((event as CustomEvent<ApiFailureEvent>).detail);
  window.addEventListener("app:api-failure", record);
  vi.stubGlobal("fetch", vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  })));
  try {
    const pending = fetchAndConsumeDocumentReadWithTimeout(url, {}, 50, consume);
    const timedOut = expect(pending).rejects.toThrow("client timeout");
    await vi.advanceTimersByTimeAsync(50);
    await timedOut;
    expect(events[0].requestOutcome).toBe("timeout");
    expect(isExpectedLifecycleCancellation(events[0])).toBe(false);
    const caller = new AbortController();
    const cancelled = fetchAndConsumeDocumentReadWithTimeout(url, { signal: caller.signal }, 50, consume);
    const rejected = expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    caller.abort();
    await rejected;
    expect(events[1].requestOutcome).toBe("cancelled");
    expect(isExpectedLifecycleCancellation(events[1])).toBe(false);
  } finally {
    window.removeEventListener("app:api-failure", record);
  }
});
