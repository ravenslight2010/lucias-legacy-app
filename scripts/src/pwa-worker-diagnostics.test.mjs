import assert from "node:assert/strict";
import { test } from "node:test";
import vm from "node:vm";
import { instrumentFixtureWorker } from "../../artifacts/run-calculator/e2e/pwa-worker-diagnostics.mjs";

function fixture(skip = () => Promise.resolve()) {
  class ExtendableEvent {
    constructor(type) { this.type = type; }
    waitUntil(promise) { this.waited = promise; return "native-wait-result"; }
  }
  class FetchEvent extends ExtendableEvent {
    constructor() {
      super("fetch");
      this.request = { url: "https://fixture.test/asset.js?not-recorded=1" };
    }
    respondWith(response) { this.response = response; return "native-response-result"; }
  }
  const self = { skipWaiting: skip };
  vm.runInNewContext(instrumentFixtureWorker(
    "self.fixtureBodyExecuted = true;", "old",
  ), { self, ExtendableEvent, FetchEvent, URL });
  return { self, ExtendableEvent, FetchEvent };
}

test("worker observation preserves original execution and native activation promise identity", async () => {
  const promise = Promise.resolve();
  const { self } = fixture(() => promise);
  assert.equal(self.fixtureBodyExecuted, true);
  assert.equal(self.__PWA_SMOKE_BUILD, "old");
  assert.equal(self.__PWA_WORKER_DIAGNOSTICS.skipWaitingCalls, 0);
  assert.equal(self.skipWaiting(), promise);
  await promise;
  assert.equal(self.__PWA_WORKER_DIAGNOSTICS.skipWaitingCalls, 1);
  assert.equal(self.__PWA_WORKER_DIAGNOSTICS.skipWaitingSettled, 1);
});

test("worker observation retains pending event types without consuming bodies or query data", async () => {
  const { self, FetchEvent } = fixture();
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  const event = new FetchEvent();
  assert.equal(event.waitUntil(promise), "native-wait-result");
  assert.equal(event.respondWith(promise), "native-response-result");
  assert.equal(event.waited, promise);
  assert.equal(event.response, promise);
  const pending = self.__PWA_WORKER_DIAGNOSTICS.pending;
  assert.equal(pending.length, 2);
  assert.ok(pending.every((item) => item.event === "fetch"
    && item.resource === "https://fixture.test/asset.js"));
  resolve({});
  await promise;
  // The native promise here crosses the VM realm; drain its assimilation
  // microtasks before inspecting the observer's settled state.
  await new Promise(setImmediate);
  assert.equal(self.__PWA_WORKER_DIAGNOSTICS.pending.length, 0);
});

test("worker observation preserves native thrown errors and rejected promises", async () => {
  const failure = new Error("native fixture failure");
  const throwing = fixture(() => { throw failure; });
  assert.throws(() => throwing.self.skipWaiting(), (error) => error === failure);
  const rejection = Promise.reject(failure);
  const { self } = fixture(() => rejection);
  assert.equal(self.skipWaiting(), rejection);
  await assert.rejects(rejection, (error) => error === failure);
  assert.equal(self.__PWA_WORKER_DIAGNOSTICS.skipWaitingRejected, 1);
});

test("worker fixture markers cannot inject arbitrary source", () => {
  assert.throws(() => instrumentFixtureWorker("", "old\nself.unexpected = true"),
    /Unknown fixture build/u);
});
