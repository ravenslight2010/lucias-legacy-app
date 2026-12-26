import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { confirmUpdateStartup, createUpdateCoordinator, prepareUpdatedWorker, PUBLISHED_BUILD_RETRY_DELAY_MS, UPDATE_STAGE_TIMEOUT_MS, WORKER_ACTIVATION_SETTLE_MS } from "./pwaUpdateCoordinator";
import { updateAndReload } from "./pwaUpdateRecovery";

beforeEach(() => vi.useFakeTimers());
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); sessionStorage.clear(); });
function setup(extra = {}) {
  const reload = vi.fn();
  const changed = vi.fn();
  const coordinator = createUpdateCoordinator({
    running: "old-build", identity: vi.fn().mockResolvedValue("new-build"),
    registration: () => undefined, safe: () => true, reload, changed, ...extra,
  });
  return { ...coordinator, reload, changed };
}
describe("data-safe update coordinator", () => {
  it("reproduces the legacy stranded activation: resolved activation is not a navigation", async () => {
    const reload = vi.fn();
    await updateAndReload({
      update: vi.fn().mockResolvedValue(undefined), waiting: {} as ServiceWorker,
    }, vi.fn().mockResolvedValue(undefined), reload);
    expect(reload).not.toHaveBeenCalled();
  });
  it("recovers when the published identity check fails once", async () => {
    const identity = vi.fn()
      .mockRejectedValueOnce(new Error("temporarily unavailable"))
      .mockResolvedValue("new-build");
    const c = setup({ identity });
    const checking = c.check();
    await vi.advanceTimersByTimeAsync(PUBLISHED_BUILD_RETRY_DELAY_MS);
    await checking;
    expect(c.snapshot()).toMatchObject({ phase: "ready", target: "new-build" });
    expect(identity).toHaveBeenCalledTimes(2);
  });
  it("does not call an unavailable identity current and supports retry", async () => {
    const identity = vi.fn()
      .mockRejectedValueOnce(new Error("unavailable"))
      .mockRejectedValueOnce(new Error("still unavailable"))
      .mockResolvedValue("old-build");
    const c = setup({ identity });
    const checking = c.check();
    await vi.advanceTimersByTimeAsync(PUBLISHED_BUILD_RETRY_DELAY_MS);
    await checking;
    expect(c.snapshot()).toMatchObject({ phase: "failed", stage: "identity" });
    expect(identity).toHaveBeenCalledTimes(2);
    await c.check();
    expect(c.snapshot().phase).toBe("current");
    expect(identity).toHaveBeenCalledTimes(3);
  });
  it("requires the intended next-page identity before reporting completion", async () => {
    const c = setup();
    await c.update();
    expect(c.reload).toHaveBeenCalledOnce();
    expect(c.snapshot().phase).not.toBe("confirmed");
    expect(confirmUpdateStartup("old-build")).toBe("failed");
    const retry = setup();
    await retry.update();
    expect(confirmUpdateStartup("new-build")).toBe("confirmed");
    expect(confirmUpdateStartup("new-build")).toBeNull();
  });
  it("blocks explicit actions and rechecks safety after asynchronous work", async () => {
    let safe = false;
    const identity = vi.fn(async () => { safe = false; return "new-build"; });
    const c = setup({ safe: () => safe, identity });
    await c.update();
    expect(c.snapshot().phase).toBe("blocked");
    expect(identity).not.toHaveBeenCalled();
    safe = true;
    await c.update();
    expect(c.reload).not.toHaveBeenCalled();
    expect(c.snapshot().phase).toBe("blocked");
  });
  it("retains a manual request made while discovery is in flight without bypassing safety", async () => {
    let release!: (identity: string) => void;
    const identity = new Promise<string>((resolve) => { release = resolve; });
    const c = setup({
      identity: () => identity, safe: () => false,
      subscribeSafe: () => vi.fn(),
    });
    const checking = c.check();
    const requested = c.requestUpdate();
    release("new-build");
    await Promise.all([checking, requested]);
    expect(c.snapshot()).toMatchObject({ phase: "waiting", stage: "safety" });
    expect(c.reload).not.toHaveBeenCalled();
  });
  it("retains a request during the ready notification before discovery settles", async () => {
    let requested: Promise<void> | undefined;
    const c = setup({
      safe: () => false,
      subscribeSafe: () => vi.fn(),
      changed: (state: { phase: string }) => {
        if (state.phase === "ready") requested = c.requestUpdate();
      },
    });
    await c.check();
    await requested;
    expect(c.snapshot()).toMatchObject({ phase: "waiting", stage: "safety" });
    expect(c.reload).not.toHaveBeenCalled();
  });
  it("retains a direct update during the ready notification before discovery settles", async () => {
    let updating: Promise<void> | undefined;
    const c = setup({
      changed: (state: { phase: string }) => {
        if (state.phase === "ready") updating = c.update();
      },
    });

    await c.check();
    await updating;

    expect(c.reload).toHaveBeenCalledOnce();
  });
  it("does not duplicate a handoff already awaiting discovery", async () => {
    let release!: (identity: string) => void;
    const identity = new Promise<string>((resolve) => { release = resolve; });
    const c = setup({ identity: () => identity });
    const updating = c.update();
    const requested = c.requestUpdate();
    release("new-build");
    await Promise.all([updating, requested]);
    expect(c.reload).toHaveBeenCalledOnce();
  });
  it("honors cancellation while a manual request is awaiting discovery", async () => {
    let release!: (identity: string) => void;
    const identity = new Promise<string>((resolve) => { release = resolve; });
    const c = setup({ identity: () => identity });
    const checking = c.check();
    const requested = c.requestUpdate();
    c.cancelQueuedUpdate();
    release("new-build");
    await Promise.all([checking, requested]);
    expect(c.snapshot().phase).toBe("ready");
    expect(c.reload).not.toHaveBeenCalled();
  });
  it("queues a manual update until work is safe, then performs the normal verified handoff", async () => {
    let safe = false;
    let notifySafetyChange: (() => void) | undefined;
    const c = setup({
      safe: () => safe,
      subscribeSafe: (notify: () => void) => {
        notifySafetyChange = notify;
        return () => { notifySafetyChange = undefined; };
      },
    });

    await c.check();
    await c.requestUpdate();
    expect(c.snapshot()).toMatchObject({ phase: "waiting", target: "new-build" });
    expect(c.reload).not.toHaveBeenCalled();

    safe = true;
    notifySafetyChange?.();
    await vi.waitFor(() => expect(c.reload).toHaveBeenCalledOnce());
    expect(c.snapshot().phase).toBe("updating");
    expect(confirmUpdateStartup("new-build")).toBe("confirmed");
  });
  it("lets the user cancel a queued update without changing the running page", async () => {
    let safe = false;
    const c = setup({
      safe: () => safe,
      subscribeSafe: () => () => undefined,
    });
    await c.check();
    await c.requestUpdate();

    c.cancelQueuedUpdate();

    expect(c.snapshot().phase).toBe("deferred");
    expect(c.reload).not.toHaveBeenCalled();
  });
  it("allows a deferred manual update to be explicitly resumed", async () => {
    let safe = false;
    const c = setup({
      safe: () => safe,
      subscribeSafe: () => () => undefined,
    });
    await c.check();
    await c.requestUpdate();
    c.cancelQueuedUpdate();
    safe = true;

    await c.requestUpdate();

    expect(c.reload).toHaveBeenCalledOnce();
    expect(c.snapshot().phase).toBe("updating");
  });
  it("does not report completion when startup is interrupted or the target changed", async () => {
    const c = setup({ identity: vi.fn().mockResolvedValueOnce("new-build").mockResolvedValue("newer-build") });
    await c.update();
    expect(c.reload).not.toHaveBeenCalled();
    expect(c.snapshot()).toMatchObject({ phase: "failed", stage: "identity-changed" });
  });
  it("does not use stale target metadata after a failed retry", async () => {
    const identity = vi.fn().mockResolvedValueOnce("new-build").mockRejectedValue(new Error());
    const c = setup({ identity });
    await c.check();
    const failedCheck = c.check();
    await vi.advanceTimersByTimeAsync(PUBLISHED_BUILD_RETRY_DELAY_MS);
    await failedCheck;
    const failedUpdate = c.update();
    await vi.advanceTimersByTimeAsync(PUBLISHED_BUILD_RETRY_DELAY_MS);
    await failedUpdate;
    expect(c.reload).not.toHaveBeenCalled();
  });
  it("waits for actual activation without relying on controlling, and times out retryably", async () => {
    vi.useFakeTimers();
    const worker = new EventTarget() as ServiceWorker;
    Object.defineProperty(worker, "state", { configurable: true, value: "installed" });
    worker.postMessage = vi.fn();
    const registration = { waiting: worker, update: vi.fn(() => new Promise(() => {})) } as unknown as ServiceWorkerRegistration;
    let done = false;
    const pending = prepareUpdatedWorker(registration).then(() => { done = true; });
    await vi.advanceTimersByTimeAsync(100);
    expect(done).toBe(false);
    expect(worker.postMessage).not.toHaveBeenCalled();
    Object.defineProperty(worker, "state", { configurable: true, value: "activated" });
    worker.dispatchEvent(new Event("statechange"));
    await pending;
    expect(done).toBe(true);
    await vi.advanceTimersByTimeAsync(WORKER_ACTIVATION_SETTLE_MS);
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(registration.update).not.toHaveBeenCalled();
    Object.defineProperty(worker, "state", { configurable: true, value: "installing" });
    const stalled = prepareUpdatedWorker(registration);
    const assertion = expect(stalled).rejects.toThrow("activation");
    await vi.advanceTimersByTimeAsync(UPDATE_STAGE_TIMEOUT_MS);
    await assertion;
  });
  it("targets the installed worker even before the registration helper sees it waiting", async () => {
    const worker = new EventTarget() as ServiceWorker;
    Object.defineProperty(worker, "state", { configurable: true, value: "installed" });
    worker.postMessage = vi.fn();
    const registration = { waiting: null, installing: worker } as unknown as ServiceWorkerRegistration;
    const requestSkipWaiting = vi.fn(async (target: ServiceWorker) => {
      expect(target).toBe(worker);
    });

    const pending = prepareUpdatedWorker(registration, requestSkipWaiting);
    await vi.advanceTimersByTimeAsync(WORKER_ACTIVATION_SETTLE_MS - 1);
    expect(requestSkipWaiting).not.toHaveBeenCalled();
    expect(worker.postMessage).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(requestSkipWaiting).toHaveBeenCalledWith(worker);
    expect(worker.postMessage).toHaveBeenCalledWith({ type: "SKIP_WAITING" });
    Object.defineProperty(worker, "state", { configurable: true, value: "activated" });
    worker.dispatchEvent(new Event("statechange"));

    await pending;
  });
  it("does not extend the activation deadline for the Chromium settling interval", async () => {
    const worker = new EventTarget() as ServiceWorker;
    Object.defineProperty(worker, "state", { value: "installed" });
    worker.postMessage = vi.fn();
    const registration = { waiting: worker } as ServiceWorkerRegistration;
    const pending = expect(prepareUpdatedWorker(registration)).rejects.toThrow("activation");
    await vi.advanceTimersByTimeAsync(WORKER_ACTIVATION_SETTLE_MS);
    expect(worker.postMessage).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(UPDATE_STAGE_TIMEOUT_MS - WORKER_ACTIVATION_SETTLE_MS);
    await pending;
  });
  it("does not navigate if work starts while activation is pending", async () => {
    let safe = true;
    const worker = new EventTarget() as ServiceWorker;
    Object.defineProperty(worker, "state", { configurable: true, value: "installed" });
    worker.postMessage = vi.fn();
    const registration = { waiting: worker } as ServiceWorkerRegistration;
    const c = setup({ safe: () => safe, registration: () => registration });
    await c.check();
    const updating = c.update();
    safe = false;
    Object.defineProperty(worker, "state", { configurable: true, value: "activated" });
    worker.dispatchEvent(new Event("statechange"));
    await updating;
    expect(c.reload).not.toHaveBeenCalled();
    expect(c.snapshot().phase).toBe("blocked");
  });
  it("checks fresh recovery proof after activation and bounds interrupted navigation", async () => {
    const c = setup();
    await c.update(() => true, async () => false);
    expect(c.reload).not.toHaveBeenCalled();
    expect(c.snapshot().phase).toBe("blocked");
    await c.update(() => true, async () => true);
    expect(c.snapshot().phase).toBe("updating");
    await vi.advanceTimersByTimeAsync(UPDATE_STAGE_TIMEOUT_MS);
    expect(c.snapshot()).toMatchObject({ phase: "failed", stage: "startup" });
  });
  it("allows guarded same-build error recovery without calling it an update completion", async () => {
    const c = setup({ identity: async () => "old-build" });
    await c.update();
    expect(c.reload).not.toHaveBeenCalled();
    await c.update(() => true, async () => true);
    expect(c.reload).toHaveBeenCalledOnce();
    expect(confirmUpdateStartup("old-build")).toBeNull();
  });
});
