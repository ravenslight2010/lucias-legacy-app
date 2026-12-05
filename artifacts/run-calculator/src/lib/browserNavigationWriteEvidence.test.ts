// @vitest-environment node
import { afterEach, expect, it, vi } from "vitest";
import type { Page, Request } from "@playwright/test";
import { observeAcknowledgedNavigationWrites } from "../../e2e/webkit-acknowledged-navigation-writes";
import { observeWebKitUnloadTelemetry } from "../../e2e/webkit-unload-diagnostics";

vi.mock("../../e2e/webkit-unload-diagnostics", () => ({
  observeWebKitUnloadTelemetry: vi.fn(async () => () => null),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

const origin = "http://127.0.0.1:12345";
const url = `${origin}/api/sync/today?today=2026-12-05&epoch=0`;
const error = () => Object.assign(
  new Error("/127.0.0.1:12345/api/sync/today?today=2026-12-05&epoch=0 due to access control checks."),
  { name: "Fetch API cannot load http" },
);

async function fixture(engine = "webkit") {
  vi.useFakeTimers();
  vi.setSystemTime(1_000);
  const frame = {};
  const on = vi.fn();
  const page = { on, mainFrame: () => frame } as unknown as Page;
  const errors: string[] = [];
  const observer = await observeAcknowledgedNavigationWrites(
    page, engine, new Set([origin]), errors,
  );
  const emit = (name: string, value: unknown) =>
    on.mock.calls.find(([event]) => event === name)?.[1](value);
  const boundary = () =>
    vi.mocked(observeWebKitUnloadTelemetry).mock.calls.at(-1)![3]!({ at: 1_000, origin });
  const request = {
    url: () => url, method: () => "PUT", frame: () => frame,
    isNavigationRequest: () => false,
  } as unknown as Request;
  return { observer, errors, emit, boundary, request, frame, on };
}

it("keeps the error until a real exit, old-document request and 2xx response are correlated", async () => {
  const peer = await fixture();
  peer.boundary();
  vi.setSystemTime(1_010);
  peer.emit("request", peer.request);
  vi.setSystemTime(1_020);
  expect(peer.observer.recordIfCandidate(error())).toBe(true);
  expect(peer.errors).toEqual([error().message]);
  vi.setSystemTime(1_030);
  peer.emit("framenavigated", peer.frame);
  peer.emit("response", { request: () => peer.request, status: () => 200 });
  expect(peer.observer.consumeAcknowledged()).toEqual(["/api/sync/today"]);
  expect(peer.errors).toEqual([]);
});

it("leaves an unacknowledged or rejected save visible", async () => {
  const peer = await fixture();
  peer.boundary();
  vi.setSystemTime(1_010);
  peer.emit("request", peer.request);
  vi.setSystemTime(1_020);
  peer.observer.recordIfCandidate(error());
  vi.setSystemTime(1_030);
  peer.emit("framenavigated", peer.frame);
  peer.emit("response", { request: () => peer.request, status: () => 403 });
  expect(peer.observer.consumeAcknowledged()).toEqual([]);
  expect(peer.errors).toEqual([error().message]);
});

it("never captures an active-document error before unload or after the new document commits", async () => {
  const peer = await fixture();
  expect(peer.observer.recordIfCandidate(error())).toBe(false);
  peer.boundary();
  peer.emit("framenavigated", peer.frame);
  expect(peer.observer.recordIfCandidate(error())).toBe(false);
  expect(peer.observer.consumeAcknowledged()).toEqual([]);
});

it("cannot remove duplicate errors without a separate acknowledged outgoing write", async () => {
  const peer = await fixture();
  peer.boundary();
  vi.setSystemTime(1_010);
  peer.emit("request", peer.request);
  vi.setSystemTime(1_020);
  peer.observer.recordIfCandidate(error());
  peer.observer.recordIfCandidate(error());
  vi.setSystemTime(1_030);
  peer.emit("framenavigated", peer.frame);
  peer.emit("response", { request: () => peer.request, status: () => 200 });
  peer.observer.consumeAcknowledged();
  expect(peer.errors).toEqual([error().message]);
});

it("does not change Chromium error handling", async () => {
  const peer = await fixture("chromium");
  expect(peer.on).not.toHaveBeenCalled();
  expect(observeWebKitUnloadTelemetry).not.toHaveBeenCalled();
  expect(peer.observer.recordIfCandidate(error())).toBe(false);
});

it("keeps errors visible when capture bounds are exceeded", async () => {
  const peer = await fixture();
  peer.boundary();
  vi.setSystemTime(1_010);
  const requests = Array.from({ length: 9 }, () => ({ ...peer.request }));
  for (const request of requests) peer.emit("request", request);
  vi.setSystemTime(1_020);
  peer.observer.recordIfCandidate(error());
  vi.setSystemTime(1_030);
  peer.emit("framenavigated", peer.frame);
  for (const request of requests) {
    peer.emit("response", { request: () => request, status: () => 200 });
  }
  expect(peer.observer.consumeAcknowledged()).toEqual([]);
  expect(peer.errors).toEqual([error().message]);
});

it("also requires acknowledgement for writes already pending at the exit boundary", async () => {
  const peer = await fixture();
  vi.setSystemTime(990);
  peer.emit("request", peer.request);
  peer.boundary();
  vi.setSystemTime(1_020);
  peer.observer.recordIfCandidate(error());
  vi.setSystemTime(1_030);
  peer.emit("framenavigated", peer.frame);
  peer.emit("response", { request: () => peer.request, status: () => 200 });
  peer.observer.consumeAcknowledged();
  expect(peer.errors).toEqual([]);
});

it("never borrows an orphaned acknowledgement from a previous document", async () => {
  const peer = await fixture();
  vi.setSystemTime(990);
  peer.emit("request", peer.request);
  peer.emit("framenavigated", peer.frame);
  peer.boundary();
  vi.setSystemTime(1_020);
  peer.observer.recordIfCandidate(error());
  vi.setSystemTime(1_030);
  peer.emit("framenavigated", peer.frame);
  peer.emit("response", { request: () => peer.request, status: () => 200 });
  expect(peer.observer.consumeAcknowledged()).toEqual([]);
  expect(peer.errors).toEqual([error().message]);
});
