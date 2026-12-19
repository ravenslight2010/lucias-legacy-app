// Fixture-only observation: preserve native arguments, return values and
// rejections. Never activate a worker, consume response bodies or record data.
function installWorkerObserver(build) {
  const state = {
    build, skipWaitingCalls: 0, skipWaitingSettled: 0,
    skipWaitingRejected: 0, pending: [],
  };
  self.__PWA_SMOKE_BUILD = build;
  self.__PWA_WORKER_DIAGNOSTICS = state;
  const pending = new Map();
  let sequence = 0;
  const refresh = () => { state.pending = [...pending.values()].slice(0, 20); };
  function observe(promise, event, kind) {
    const id = ++sequence;
    const url = event.request ? new URL(event.request.url) : null;
    pending.set(id, {
      kind, event: event.type, at: Date.now(),
      resource: url ? `${url.origin}${url.pathname}`.slice(0, 180) : null,
    });
    refresh();
    const settled = () => { pending.delete(id); refresh(); };
    Promise.resolve(promise).then(settled, settled);
  }
  const skip = self.skipWaiting;
  self.skipWaiting = function (...args) {
    state.skipWaitingCalls += 1;
    const result = skip.apply(this, args);
    result.then(() => { state.skipWaitingSettled += 1; },
      () => { state.skipWaitingRejected += 1; });
    return result;
  };
  const wait = ExtendableEvent.prototype.waitUntil;
  ExtendableEvent.prototype.waitUntil = function (promise) {
    const result = wait.call(this, promise);
    observe(promise, this, "waitUntil");
    return result;
  };
  const respond = FetchEvent.prototype.respondWith;
  FetchEvent.prototype.respondWith = function (response) {
    const result = respond.call(this, response);
    observe(response, this, "respondWith");
    return result;
  };
}

export function instrumentFixtureWorker(source, build) {
  if (build !== "old" && build !== "new") throw new Error("Unknown fixture build");
  return `(${installWorkerObserver.toString()})(${JSON.stringify(build)});\n${source}\n// pwa-handoff-smoke:${build}\n`;
}
