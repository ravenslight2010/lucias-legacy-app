// @vitest-environment node
import vm from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import type { Page } from "@playwright/test";
import { EXPECTED_READ_LIFECYCLE_ABORT_REASON } from "./documentReadScope";
import {
  consumeConfirmedExitRead, installExitFetchProbe, observeWebKitExitReads,
  type ExitReadContext,
} from "../../e2e/webkit-exit-reads";

vi.mock("../../e2e/isolation", () => ({ uniqueTestId: () => "exit-probe" }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const origin = "http://127.0.0.1:12345";
const url = `${origin}/api/merged-away`;
const error = () => Object.assign(
  new Error("/127.0.0.1:12345/api/merged-away due to access control checks."),
  { name: "Fetch API cannot load http" },
);
const context = (): ExitReadContext => ({
  intent: { id: 1, doc: "old", url, method: "GET", leaving: true, at: 1_012 },
  document: { id: "old", origin, createdAt: 900, leftAt: 1_010, committedAt: 1_020 },
  at: 1_015, overflowed: false, nonReadObserved: false, consumed: new Set(),
  reads: [{
    id: 1, doc: "new", url, method: "GET", leaving: false, at: 1_025,
    docCreatedAt: 1_020, completedAt: 1_030, status: 200,
  }],
});

it("requires an exact exiting-document GET and a successful later-document read", () => {
  const proof = context();
  expect(consumeConfirmedExitRead(error(), "webkit", proof)).toBe("/api/merged-away");
  expect(consumeConfirmedExitRead(error(), "webkit", proof)).toBeNull();
});

it("requires a proven owned abort at the exit boundary for a read that started earlier", () => {
  const proof = context();
  Object.assign(proof.intent, { at: 1_005, leaving: false, lifecycleAbortAt: 1_012 });
  expect(consumeConfirmedExitRead(error(), "webkit", proof)).toBe("/api/merged-away");
  for (const change of [
    { lifecycleAbortAt: undefined }, { lifecycleAbortAt: 1_009 }, { lifecycleAbortAt: 1_016 },
    { at: 1_011 }, { method: "PUT" }, { leaving: true },
  ]) {
    const invalid = context();
    Object.assign(invalid.intent, { at: 1_005, leaving: false, lifecycleAbortAt: 1_012 }, change);
    expect(consumeConfirmedExitRead(error(), "webkit", invalid)).toBeNull();
  }
  const missingFreshRead = context();
  Object.assign(missingFreshRead.intent, { at: 1_005, leaving: false, lifecycleAbortAt: 1_012 });
  missingFreshRead.reads = [];
  expect(consumeConfirmedExitRead(error(), "webkit", missingFreshRead)).toBeNull();
});

it("records only bounded cancellation ownership and preserves successful response identity", async () => {
  const response = { status: 200 };
  const original = vi.fn().mockResolvedValue(response);
  const debug = vi.fn();
  const target = Object.assign(new EventTarget(), { fetch: original, top: undefined as unknown });
  target.top = target;
  const sandbox = vm.createContext({
    window: target, location: { origin, href: `${origin}/` }, performance: { timeOrigin: 1000 },
    console: { debug }, URL, Request, AbortSignal,
  });
  vm.runInContext(`(${installExitFetchProbe.toString()})(${JSON.stringify({
    marker: "probe", readPaths: ["/api/merged-away"], lifecycleAbortReason: EXPECTED_READ_LIFECYCLE_ABORT_REASON,
  })})`, sandbox);
  const owned = new AbortController();
  const unknown = new AbortController();
  const init = { signal: owned.signal };
  expect(await target.fetch("/api/merged-away", init)).toBe(response);
  expect(original).toHaveBeenLastCalledWith("/api/merged-away", init);
  await target.fetch("/api/merged-away", { signal: unknown.signal });
  target.dispatchEvent(new Event("beforeunload"));
  owned.abort(new DOMException(EXPECTED_READ_LIFECYCLE_ABORT_REASON, "AbortError"));
  unknown.abort();
  const cancellations = debug.mock.calls.map(([text]) => JSON.parse(text.slice("probe ".length)))
    .filter((record) => record.kind === "lifecycle-abort");
  expect(cancellations.map((record) => [record.id, record.leaving, record.owned]))
    .toEqual([[1, true, true], [2, true, false]]);
  expect(JSON.stringify(cancellations)).not.toContain(EXPECTED_READ_LIFECYCLE_ABORT_REASON);
});

it.each(["/api/master-data/bootstrap", "/api/factory-data/operational", "/api/qc/import-review-badges"])(
  "requires the same strict document and method proof for %s",
  (path) => {
    const makeProof = () => {
      const proof = context();
      proof.intent.url = `${origin}${path}`;
      proof.reads[0].url = `${origin}${path}`;
      return proof;
    };
    const diagnostic = () => Object.assign(
      new Error(`/127.0.0.1:12345${path} due to access control checks.`),
      { name: "Fetch API cannot load http" },
    );
    expect(consumeConfirmedExitRead(diagnostic(), "webkit", makeProof())).toBe(path);
    const active = makeProof();
    active.intent.leaving = false;
    expect(consumeConfirmedExitRead(diagnostic(), "webkit", active)).toBeNull();
    const write = makeProof();
    write.nonReadObserved = true;
    expect(consumeConfirmedExitRead(diagnostic(), "webkit", write)).toBeNull();
    const failedRecovery = makeProof();
    failedRecovery.reads[0].status = 503;
    expect(consumeConfirmedExitRead(diagnostic(), "webkit", failedRecovery)).toBeNull();
  },
);

it("never ignores active-page errors, writes, mismatched documents or stale exit windows", () => {
  for (const change of [
    { method: "PUT" }, { leaving: false }, { doc: "other" }, { at: 1_009 },
    { url: `${origin}/api/die-types` },
  ]) {
    const proof = context();
    Object.assign(proof.intent, change);
    expect(consumeConfirmedExitRead(error(), "webkit", proof)).toBeNull();
  }
  for (const change of [
    { leftAt: null }, { committedAt: null }, { committedAt: 1_014 },
    { origin: "http://localhost:12345" },
  ]) {
    const proof = context();
    Object.assign(proof.document, change);
    expect(consumeConfirmedExitRead(error(), "webkit", proof)).toBeNull();
  }
  const stale = context();
  stale.document.leftAt = -2_000;
  expect(consumeConfirmedExitRead(error(), "webkit", stale)).toBeNull();
});

it("rejects missing, failed, same-document, earlier-document or unrelated read results", () => {
  for (const change of [
    { status: 403 }, { status: 500 }, { doc: "old" }, { docCreatedAt: 900 },
    { at: 1_019 }, { completedAt: 1_014 }, { leaving: true }, { method: "PUT" },
    { url: `${origin}/api/die-types` },
  ]) {
    const proof = context();
    Object.assign(proof.reads[0], change);
    expect(consumeConfirmedExitRead(error(), "webkit", proof)).toBeNull();
  }
  expect(consumeConfirmedExitRead(error(), "webkit", { ...context(), reads: [] })).toBeNull();
  expect(consumeConfirmedExitRead(error(), "webkit", { ...context(), overflowed: true })).toBeNull();
  expect(consumeConfirmedExitRead(error(), "webkit", { ...context(), nonReadObserved: true })).toBeNull();
});

it("retains ordinary exceptions, other engines, queries and unknown routes", () => {
  expect(consumeConfirmedExitRead(error(), "chromium", context())).toBeNull();
  expect(consumeConfirmedExitRead(new Error("real exception"), "webkit", context())).toBeNull();
  for (const path of ["/api/sync/today", "/unknown", "/api/merged-away?unknown=value"]) {
    const proof = context();
    proof.intent.url = `${origin}${path}`;
    proof.reads[0].url = proof.intent.url;
    const other = Object.assign(new Error(`/127.0.0.1:12345${path} due to access control checks.`), { name: error().name });
    expect(consumeConfirmedExitRead(other, "webkit", proof)).toBeNull();
  }
});

it("preserves fetch arguments, response objects and original rejection reasons without logging bodies", async () => {
  const response = { status: 200 };
  const original = vi.fn().mockResolvedValue(response);
  const debug = vi.fn();
  const target = Object.assign(new EventTarget(), { fetch: original, top: undefined as unknown });
  target.top = target;
  const sandbox = vm.createContext({
    window: target, location: { origin, href: `${origin}/` }, performance: { timeOrigin: 1_000 },
    console: { debug }, URL, Request,
  });
  vm.runInContext(`(${installExitFetchProbe.toString()})({marker:"probe",readPaths:["/api/merged-away"]})`, sandbox);
  const init = { headers: { "x-private-test": "private-header-value" } };
  expect(await target.fetch("/api/merged-away", init)).toBe(response);
  expect(original).toHaveBeenCalledWith("/api/merged-away", init);
  target.dispatchEvent(new Event("beforeunload"));
  const write = { method: "PUT", body: "private-body-value", keepalive: true };
  expect(await target.fetch("/api/sync/today?epoch=0", write)).toBe(response);
  expect(original).toHaveBeenLastCalledWith("/api/sync/today?epoch=0", write);
  const catalogWrite = Promise.resolve(response);
  original.mockReturnValueOnce(catalogWrite);
  expect(target.fetch("/api/merged-away", { method: "PUT", body: "private-body-value" })).toBe(catalogWrite);
  const failure = new Error("original failure");
  original.mockRejectedValueOnce(failure);
  await expect(target.fetch("/api/merged-away")).rejects.toBe(failure);
  const metadata = debug.mock.calls.map(([text]) => String(text)).join("\n");
  expect(metadata).not.toContain("private-body-value");
  expect(metadata).not.toContain("private-header-value");
  expect(metadata).toContain('"kind":"write-start"');
  expect(metadata).toContain('"kind":"rejected"');
  expect(metadata).toContain('"kind":"other-intent"');
});

async function observerFixture(preExit = false) {
  vi.useFakeTimers();
  vi.setSystemTime(1_000);
  const on = vi.fn();
  const frame = {};
  const page = {
    on, mainFrame: () => frame,
    addInitScript: vi.fn().mockResolvedValue(undefined), evaluate: vi.fn().mockResolvedValue(undefined),
  } as unknown as Page;
  const errors: string[] = [];
  const observer = await observeWebKitExitReads(page, "webkit", errors);
  const listener = on.mock.calls.find(([event]) => event === "console")![1];
  const send = (value: Record<string, unknown>) =>
    listener({ type: () => "debug", text: () => `exit-probe ${JSON.stringify({ origin, ...value })}` });
  send({ kind: "document", doc: "old" });
  if (preExit) {
    vi.setSystemTime(1_005);
    send({ kind: "intent", doc: "old", id: 1, url, method: "GET", leaving: false });
  }
  vi.setSystemTime(1_010);
  send({ kind: "leave", doc: "old" });
  vi.setSystemTime(1_012);
  if (!preExit) send({ kind: "intent", doc: "old", id: 1, url, method: "GET", leaving: true });
  vi.setSystemTime(1_015);
  const sameDocumentNavigation = () => on.mock.calls.find(([event]) => event === "framenavigated")![1](frame);
  const commit = () => {
    on.mock.calls.find(([event]) => event === "request")![1]({ isNavigationRequest: () => true, frame: () => frame });
    sameDocumentNavigation();
  };
  return { observer, errors, send, commit, sameDocumentNavigation };
}

it.each([true, false])("retains an in-flight exit diagnostic unless ownership and fresh-read proof both hold (%s)", async (owned) => {
  const peer = await observerFixture(true);
  peer.send({ kind: "lifecycle-abort", doc: "old", id: 1, url, method: "GET", leaving: true, owned });
  expect(peer.observer.recordIfCandidate(error())).toBe(owned);
  if (!owned) return;
  expect(peer.errors).toHaveLength(1);
  vi.setSystemTime(1_020);
  peer.commit();
  peer.send({ kind: "document", doc: "new" });
  vi.setSystemTime(1_025);
  peer.send({ kind: "intent", doc: "new", id: 1, url, method: "GET", leaving: false });
  vi.setSystemTime(1_030);
  peer.send({ kind: "result", doc: "new", id: 1, url, status: 200 });
  expect(peer.observer.consumeConfirmed()).toEqual(["/api/merged-away"]);
  expect(peer.errors).toEqual([]);
});

it("fails closed until a later document actually completes the same read", async () => {
  const peer = await observerFixture();
  expect(peer.observer.recordIfCandidate(error())).toBe(true);
  expect(peer.errors).toHaveLength(1);
  vi.setSystemTime(1_020);
  peer.send({ kind: "document", doc: "new" });
  vi.setSystemTime(1_025);
  peer.send({ kind: "intent", doc: "new", id: 1, url, method: "GET", leaving: false });
  vi.setSystemTime(1_030);
  peer.send({ kind: "result", doc: "new", id: 1, url, status: 200 });
  expect(peer.observer.consumeConfirmed()).toEqual(["/api/merged-away"]);
  expect(peer.errors).toEqual([]);
});

it("does not allow a prior exit to hide a new active-page error at the same URL", async () => {
  const peer = await observerFixture();
  vi.setSystemTime(1_020);
  peer.send({ kind: "document", doc: "new" });
  vi.setSystemTime(1_025);
  peer.send({ kind: "intent", doc: "new", id: 1, url, method: "GET", leaving: false });
  expect(peer.observer.recordIfCandidate(error())).toBe(false);
  expect(peer.observer.consumeConfirmed()).toEqual([]);
});

it("retains errors when evidence is malformed or a fresh read fails", async () => {
  const peer = await observerFixture();
  peer.observer.recordIfCandidate(error());
  vi.setSystemTime(1_020);
  peer.send({ kind: "document", doc: "new" });
  peer.send({ kind: "intent", doc: "new", id: 1, url, method: "GET", leaving: false });
  peer.send({ kind: "result", doc: "new", id: 1, url, status: 503 });
  expect(peer.observer.consumeConfirmed()).toEqual([]);
  expect(peer.errors).toHaveLength(1);
});

it("closes the old document at real navigation even before new console metadata arrives", async () => {
  const peer = await observerFixture();
  peer.commit();
  expect(peer.observer.recordIfCandidate(error())).toBe(false);
});

it("does not confuse client-side history navigation with a replacement document", async () => {
  const peer = await observerFixture();
  peer.sameDocumentNavigation();
  expect(peer.observer.recordIfCandidate(error())).toBe(true);
  expect(peer.errors).toHaveLength(1);
});

it("cannot remove an error after evidence overflow even with a successful fresh read", async () => {
  const peer = await observerFixture();
  peer.observer.recordIfCandidate(error());
  peer.send({ kind: "overflow", doc: "old" });
  vi.setSystemTime(1_020);
  peer.send({ kind: "document", doc: "new" });
  peer.send({ kind: "intent", doc: "new", id: 1, url, method: "GET", leaving: false });
  peer.send({ kind: "result", doc: "new", id: 1, url, status: 200 });
  expect(peer.observer.consumeConfirmed()).toEqual([]);
  expect(peer.errors).toHaveLength(1);
});

it("never borrows a GET's evidence after another HTTP method used the same URL", async () => {
  const peer = await observerFixture();
  peer.send({ kind: "other-intent", doc: "old", id: 2, url, method: "PUT" });
  peer.send({ kind: "intent", doc: "old", id: 3, url, method: "GET", leaving: true });
  const failure = error();
  if (!peer.observer.recordIfCandidate(failure)) peer.errors.push(failure.message);
  expect(peer.errors).toHaveLength(1);
  expect(peer.observer.consumeConfirmed()).toEqual([]);
  expect(peer.errors).toHaveLength(1);
});
