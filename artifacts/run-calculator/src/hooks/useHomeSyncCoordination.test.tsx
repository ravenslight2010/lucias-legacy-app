import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  initialResetRequiresReload,
  SSE_CONNECT_STALL_MS,
  SSE_RESUME_RESTART_MIN_AGE_MS,
  sseReopenDelay,
  useHomeSyncCoordination,
  type ForegroundRecoveryAttemptContext,
} from "./useHomeSyncCoordination";
import { FOREGROUND_RECOVERY_TIMEOUT_MS } from "../fetchWithTimeout";

class MockEventSource {
  static instances: MockEventSource[] = [];
  private events = new EventTarget();
  addEventListener = this.events.addEventListener.bind(this.events);
  removeEventListener = this.events.removeEventListener.bind(this.events);
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  // Most tests model an established stream; reconnect tests set 0 or 2.
  readyState = 1;
  close = vi.fn();

  constructor(readonly url: string) {
    MockEventSource.instances.push(this);
  }

  emit(data: unknown): void {
    this.onmessage?.({ data: JSON.stringify(data) } as MessageEvent);
  }

  heartbeat(intervalMs = 15_000): void {
    this.events.dispatchEvent(new MessageEvent("sync-heartbeat", {
      data: JSON.stringify({ intervalMs }),
    }));
  }
}

const useStableFakeTimers = () => vi.useFakeTimers({ now: new Date(2026, 5, 15, 12) });

describe("useHomeSyncCoordination", () => {
  beforeEach(() => {
    MockEventSource.instances = [];
    vi.stubGlobal("EventSource", MockEventSource);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("interrupts an old document even when another tab already updated shared storage", () => {
    // The sibling may already have persisted epoch 8; this document still
    // started at 7 and must reload instead of publishing its in-memory snapshot.
    expect(initialResetRequiresReload(8, 7)).toBe(true);
    expect(initialResetRequiresReload(7, 7)).toBe(false);
    expect(initialResetRequiresReload(6, 7)).toBe(false);
  });

  it("restarts a stream the browser closed permanently, then reports Open again", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const onOpen = vi.fn();
      const onError = vi.fn();
      let disconnect!: () => void;
      act(() => {
        disconnect = result.current.connectSse({
          clientId: "phone",
          getSnapshot: () => "",
          onOpen,
          onMessage: vi.fn(() => true),
          onError,
          onInitialBaseline: vi.fn(),
          onClose: vi.fn(),
        });
      });
      const first = MockEventSource.instances[0]! as MockEventSource & { readyState?: number };
      first.readyState = 2;
      act(() => first.onerror?.());
      expect(onError).toHaveBeenCalledTimes(1);
      expect(MockEventSource.instances).toHaveLength(1);

      act(() => { vi.advanceTimersByTime(sseReopenDelay(0)); });
      expect(first.close).toHaveBeenCalled();
      expect(MockEventSource.instances).toHaveLength(2);
      act(() => MockEventSource.instances[1]!.onopen?.());
      expect(onOpen).toHaveBeenCalledTimes(1);

      act(() => disconnect());
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(MockEventSource.instances).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  function connectPhone(
    result: { current: ReturnType<typeof useHomeSyncCoordination> },
    overrides: Partial<Parameters<ReturnType<typeof useHomeSyncCoordination>["connectSse"]>[0]> = {},
  ) {
    let disconnect!: () => void;
    act(() => {
      disconnect = result.current.connectSse({
        clientId: "phone",
        getSnapshot: () => "",
        onOpen: vi.fn(),
        onMessage: vi.fn(() => true),
        onError: vi.fn(),
        onInitialBaseline: vi.fn(),
        onClose: vi.fn(),
        ...overrides,
      });
    });
    return disconnect;
  }
  type ReadyStateSource = MockEventSource;
  const setHidden = (hidden: boolean) => {
    Object.defineProperty(document, "hidden", { configurable: true, value: hidden });
  };

  it("replaces an OPEN stream that stops delivering heartbeats without an error", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const onError = vi.fn();
      const onStalledRestart = vi.fn();
      const disconnect = connectPhone(result, { onError, onStalledRestart });
      const first = MockEventSource.instances[0]!;
      act(() => {
        first.onopen?.();
        first.heartbeat();
      });
      act(() => { vi.advanceTimersByTime(45_000); });
      expect(first.readyState).toBe(1); // No error or CLOSED/CONNECTING transition.
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(MockEventSource.instances).toHaveLength(2);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onStalledRestart).toHaveBeenCalledWith("heartbeat-gap", 45_000);
      act(() => disconnect());
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not treat transport pulses as canonical adoption or a pending-write acknowledgement", async () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const onMessage = vi.fn(() => true);
      const onInitialBaseline = vi.fn();
      const disconnect = connectPhone(result, { onMessage, onInitialBaseline });
      const first = MockEventSource.instances[0]!;
      act(() => { first.onopen?.(); first.heartbeat(); });
      expect(onMessage).not.toHaveBeenCalled();
      expect(onInitialBaseline).not.toHaveBeenCalled();
      expect(result.current.syncBaselineGateRef.current.isReady()).toBe(false);
      await act(async () => { first.emit({ initial: true }); });
      expect(result.current.syncBaselineGateRef.current.isReady()).toBe(true);
      act(() => { vi.advanceTimersByTime(45_000); });
      expect(result.current.syncBaselineGateRef.current.isReady()).toBe(false);
      // Local publish requests are retained behind the gate during replacement.
      expect(result.current.requestBaselinePush()).toBe(false);
      const second = MockEventSource.instances[1]!;
      act(() => { second.onopen?.(); second.heartbeat(); });
      expect(result.current.syncBaselineGateRef.current.isReady()).toBe(false);
      expect(onInitialBaseline).toHaveBeenCalledTimes(1);
      await act(async () => { second.emit({ initial: true }); });
      expect(result.current.syncBaselineGateRef.current.isReady()).toBe(true);
      expect(onInitialBaseline).toHaveBeenLastCalledWith(true);
      act(() => disconnect());
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a healthy idle stream open through repeated pulses and data frames", async () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const disconnect = connectPhone(result);
      const first = MockEventSource.instances[0]!;
      act(() => { first.onopen?.(); first.heartbeat(); });
      for (let i = 0; i < 5; i++) {
        act(() => { vi.advanceTimersByTime(15_000); first.heartbeat(); });
      }
      // Ordinary data also proves transport activity.
      await act(async () => { vi.advanceTimersByTime(30_000); first.emit({ calcOnly: true }); });
      act(() => { vi.advanceTimersByTime(30_000); });
      expect(MockEventSource.instances).toHaveLength(1);
      expect(first.close).not.toHaveBeenCalled();
      act(() => disconnect());
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("checks silent OPEN streams on resume without hidden-page polling or duplicate recovery", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const onStalledRestart = vi.fn();
      const disconnect = connectPhone(result, { onStalledRestart });
      const first = MockEventSource.instances[0]!;
      act(() => { first.onopen?.(); first.heartbeat(); });
      setHidden(true);
      act(() => { vi.advanceTimersByTime(120_000); });
      expect(MockEventSource.instances).toHaveLength(1);
      setHidden(false);
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pageshow"));
        window.dispatchEvent(new Event("online"));
      });
      expect(MockEventSource.instances).toHaveLength(2);
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(onStalledRestart).toHaveBeenCalledExactlyOnceWith("heartbeat-gap", 120_000);
      act(() => disconnect());
    } finally {
      setHidden(false);
      vi.useRealTimers();
    }
  });

  it("honors advertised slower cadence and ignores late pulses from replaced streams", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const disconnect = connectPhone(result);
      const first = MockEventSource.instances[0]!;
      act(() => { first.onopen?.(); first.heartbeat(60_000); });
      act(() => { vi.advanceTimersByTime(179_999); });
      expect(MockEventSource.instances).toHaveLength(1);
      act(() => { vi.advanceTimersByTime(1); });
      const second = MockEventSource.instances[1]!;
      act(() => { second.onopen?.(); second.heartbeat(); });
      act(() => { vi.advanceTimersByTime(30_000); first.heartbeat(); });
      act(() => { vi.advanceTimersByTime(15_000); });
      expect(MockEventSource.instances).toHaveLength(3);
      expect(second.close).toHaveBeenCalledTimes(1);
      act(() => disconnect());
    } finally {
      vi.useRealTimers();
    }
  });

  it("leaves a stream the browser is still retrying alone inside the stall window", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const disconnect = connectPhone(result);
      const first = MockEventSource.instances[0]! as ReadyStateSource;
      first.readyState = 0;
      act(() => first.onerror?.());
      act(() => { vi.advanceTimersByTime(SSE_CONNECT_STALL_MS - 1); });
      expect(MockEventSource.instances).toHaveLength(1);
      expect(first.close).not.toHaveBeenCalled();
      act(() => disconnect());
    } finally {
      vi.useRealTimers();
    }
  });

  it("replaces a reconnect the browser never finishes, keeping one live stream", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const onOpen = vi.fn();
      const onStalledRestart = vi.fn();
      const disconnect = connectPhone(result, { onOpen, onStalledRestart });
      const first = MockEventSource.instances[0]! as ReadyStateSource;
      first.readyState = 1;
      act(() => first.onopen?.());
      expect(onOpen).toHaveBeenCalledTimes(1);
      // The phone drops the stream; the browser's own retry hangs in CONNECTING.
      first.readyState = 0;
      act(() => first.onerror?.());
      // Repeated browser retry errors must not push the bound further out.
      act(() => { vi.advanceTimersByTime(5_000); });
      act(() => first.onerror?.());
      act(() => { vi.advanceTimersByTime(SSE_CONNECT_STALL_MS - 5_000); });
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(MockEventSource.instances).toHaveLength(2);
      expect(onStalledRestart).toHaveBeenCalledWith("watchdog", expect.any(Number));
      const second = MockEventSource.instances[1]! as ReadyStateSource;
      second.readyState = 1;
      act(() => second.onopen?.());
      expect(onOpen).toHaveBeenCalledTimes(2);
      // An open stream is never replaced by the watchdog.
      act(() => { vi.advanceTimersByTime(5 * SSE_CONNECT_STALL_MS); });
      expect(MockEventSource.instances).toHaveLength(2);
      // A late callback from the replaced stream cannot report Open again.
      act(() => first.onopen?.());
      expect(onOpen).toHaveBeenCalledTimes(2);
      act(() => disconnect());
    } finally {
      vi.useRealTimers();
    }
  });

  it("restarts a stalled reconnect once when the app returns to the foreground", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const onStalledRestart = vi.fn();
      const disconnect = connectPhone(result, { onStalledRestart });
      const first = MockEventSource.instances[0]! as ReadyStateSource;
      first.readyState = 1;
      act(() => first.onopen?.());
      setHidden(true);
      first.readyState = 0;
      act(() => first.onerror?.());
      // Hidden: the watchdog waits for the foreground instead of polling.
      act(() => { vi.advanceTimersByTime(3 * SSE_CONNECT_STALL_MS); });
      expect(MockEventSource.instances).toHaveLength(1);
      setHidden(false);
      // Resume fires several lifecycle events together; restart only once.
      act(() => {
        document.dispatchEvent(new Event("visibilitychange"));
        window.dispatchEvent(new Event("pageshow"));
        window.dispatchEvent(new Event("online"));
      });
      expect(first.close).toHaveBeenCalledTimes(1);
      expect(MockEventSource.instances).toHaveLength(2);
      expect(onStalledRestart).toHaveBeenCalledTimes(1);
      expect(onStalledRestart.mock.calls[0]![0]).toBe("resume");
      act(() => disconnect());
    } finally {
      setHidden(false);
      vi.useRealTimers();
    }
  });

  it("does not restart a fresh or open stream on resume", () => {
    useStableFakeTimers();
    try {
      const { result } = renderHook(() => useHomeSyncCoordination());
      const disconnect = connectPhone(result);
      const first = MockEventSource.instances[0]! as ReadyStateSource;
      first.readyState = 0;
      act(() => { vi.advanceTimersByTime(SSE_RESUME_RESTART_MIN_AGE_MS - 1); });
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
      expect(MockEventSource.instances).toHaveLength(1);
      first.readyState = 1;
      act(() => first.onopen?.());
      act(() => { vi.advanceTimersByTime(60_000); });
      act(() => { window.dispatchEvent(new Event("online")); });
      expect(MockEventSource.instances).toHaveLength(1);
      act(() => disconnect());
    } finally {
      vi.useRealTimers();
    }
  });

  it("caps the closed-stream restart delay", () => {
    expect(sseReopenDelay(0)).toBe(1_000);
    expect(sseReopenDelay(3)).toBe(8_000);
    expect(sseReopenDelay(50)).toBe(30_000);
  });

  it("opens the baseline only after Home acknowledges canonical adoption", async () => {
    const { result } = renderHook(() => useHomeSyncCoordination());
    const onInitialBaseline = vi.fn();
    const onMessage = vi.fn<(event: MessageEvent) => boolean>()
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true);

    let disconnect!: () => void;
    act(() => {
      disconnect = result.current.connectSse({
        clientId: "client-a",
        getSnapshot: () => "snapshot-a",
        onOpen: vi.fn(),
        onMessage,
        onError: vi.fn(),
        onInitialBaseline,
        onClose: vi.fn(),
      });
    });

    const source = MockEventSource.instances[0]!;
    expect(source.url).toContain("clientId=client-a");
    expect(source.url).toContain("snapshot=snapshot-a");

    await act(async () => {
      source.emit({ initial: true, reset: true, resetEpoch: 2, data: { stale: true } });
      await Promise.resolve();
    });
    expect(onInitialBaseline).not.toHaveBeenCalled();
    expect(result.current.requestBaselinePush()).toBe(false);

    await act(async () => {
      source.emit({ initial: true, data: { adopted: true } });
      await Promise.resolve();
    });
    expect(onInitialBaseline).toHaveBeenCalledTimes(1);
    expect(onInitialBaseline).toHaveBeenCalledWith(true);

    act(() => disconnect());
    expect(source.close).toHaveBeenCalledTimes(1);
  });

  it("applies peer frames through the existing station sync callback without reopening the baseline", async () => {
    const { result } = renderHook(() => useHomeSyncCoordination());
    let displayedCases = 12;
    const onMessage = vi.fn<(event: MessageEvent) => boolean>((event) => {
      const frame = JSON.parse(event.data as string) as { cases?: number };
      if (typeof frame.cases === "number") displayedCases = frame.cases;
      return true;
    });
    const onInitialBaseline = vi.fn();

    let disconnect!: () => void;
    act(() => {
      disconnect = result.current.connectSse({
        clientId: "screen-display",
        getSnapshot: () => "snapshot-a",
        onOpen: vi.fn(),
        onMessage,
        onError: vi.fn(),
        onInitialBaseline,
        onClose: vi.fn(),
      });
    });
    const source = MockEventSource.instances[0]!;

    await act(async () => {
      source.emit({ initial: true, cases: 12 });
      await Promise.resolve();
    });
    await act(async () => {
      source.emit({ senderId: "production-device", cases: 18 });
      await Promise.resolve();
    });

    expect(displayedCases).toBe(18);
    expect(onInitialBaseline).toHaveBeenCalledTimes(1);
    expect(onMessage).toHaveBeenCalledTimes(2);
    act(() => disconnect());
  });

  it("reconnects with the new local date and ignores late frames from yesterday", async () => {
    useStableFakeTimers();
    vi.setSystemTime(new Date(2026, 8, 14, 23, 59, 59));
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const onMessage = vi.fn<(event: MessageEvent, clientDate: string) => boolean>()
      .mockReturnValue(true);

    let disconnect!: () => void;
    act(() => {
      disconnect = result.current.connectSse({
        clientId: "client-a",
        getSnapshot: () => "",
        onOpen: vi.fn(),
        onMessage,
        onError: vi.fn(),
        onInitialBaseline: vi.fn(),
        onClose: vi.fn(),
      });
    });

    const yesterdaySource = MockEventSource.instances[0]!;
    expect(yesterdaySource.url).toContain("today=2026-09-14");

    vi.setSystemTime(new Date(2026, 8, 15, 0, 0, 1));
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });

    const todaySource = MockEventSource.instances[1]!;
    expect(yesterdaySource.close).toHaveBeenCalledTimes(1);
    expect(todaySource.url).toContain("today=2026-09-15");

    await act(async () => {
      yesterdaySource.emit({ initial: true });
      await Promise.resolve();
    });
    expect(onMessage).not.toHaveBeenCalled();

    await act(async () => {
      todaySource.emit({ initial: true });
      await Promise.resolve();
    });
    expect(onMessage).toHaveBeenCalledWith(
      expect.anything(),
      "2026-09-15",
    );

    act(() => {
      disconnect();
      unmount();
    });
    vi.advanceTimersByTime(120_000);
    expect(MockEventSource.instances).toHaveLength(2);
    vi.useRealTimers();
  });

  it("routes an SSE drop through the foreground recovery owner", async () => {
    const { result } = renderHook(() => useHomeSyncCoordination());
    const recover = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    const register = vi.fn((_task: {
      id: string;
      runOnForeground: boolean;
      order: number;
      run: () => Promise<boolean>;
    }) => vi.fn());
    let disconnect!: () => void;
    act(() => {
      disconnect = result.current.connectSse({
        clientId: "client-a",
        getSnapshot: () => "",
        onOpen: vi.fn(),
        onMessage: vi.fn(() => true),
        onError: vi.fn(),
        onInitialBaseline: vi.fn(),
        onClose: vi.fn(),
      });
    });
    let recovery!: { dispose: () => void };
    act(() => {
      recovery = result.current.registerForegroundRecovery(
        { register },
        recover,
      );
    });

    act(() => MockEventSource.instances[0]!.onerror?.());
    expect(recover).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith(expect.objectContaining({
      id: "foreground-reconcile",
      runOnForeground: true,
    }));

    act(() => {
      recovery.dispose();
      disconnect();
    });
  });

  it("does not lose an early SSE drop before recovery registration", () => {
    const { result } = renderHook(() => useHomeSyncCoordination());
    const recover = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);
    const register = vi.fn(() => vi.fn());
    act(() => {
      result.current.connectSse({
        clientId: "client-a",
        getSnapshot: () => "",
        onOpen: vi.fn(),
        onMessage: vi.fn(() => true),
        onError: vi.fn(),
        onInitialBaseline: vi.fn(),
        onClose: vi.fn(),
      });
      MockEventSource.instances[0]!.onerror?.();
    });

    act(() => {
      result.current.registerForegroundRecovery({ register }, recover);
    });

    expect(recover).toHaveBeenCalledTimes(1);
  });

  it("keeps the imperative manager operations stable across state renders", () => {
    const { result } = renderHook(() => useHomeSyncCoordination());
    const operations = {
      connectSse: result.current.connectSse,
      writeToday: result.current.writeToday,
      requestBaselinePush: result.current.requestBaselinePush,
      registerForegroundRecovery: result.current.registerForegroundRecovery,
    };

    act(() => result.current.setAutoTrackBlocked(true));

    expect(result.current.connectSse).toBe(operations.connectSse);
    expect(result.current.writeToday).toBe(operations.writeToday);
    expect(result.current.requestBaselinePush).toBe(operations.requestBaselinePush);
    expect(result.current.registerForegroundRecovery).toBe(operations.registerForegroundRecovery);
  });

  it("keeps retrying a transient failure until recovery succeeds, then stops", async () => {
    useStableFakeTimers();
    // Assert the exponential schedule, not a random jitter sample. At the
    // minimum jitter the fifth attempt can occur inside the 13.2s window.
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const recover = vi.fn<() => Promise<boolean>>()
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValueOnce(false)
      .mockResolvedValue(true);
    const register = vi.fn(() => vi.fn());
    const registration = result.current.registerForegroundRecovery({ register }, recover);
    await registration.reconcile();
    expect(recover).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1200);
    expect(recover).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(recover).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(recover).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(recover).toHaveBeenCalledTimes(5);
    registration.dispose();
    unmount();
    vi.useRealTimers();
  });

  it("dismisses routine recovery success after six seconds", async () => {
    useStableFakeTimers();
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    act(() => result.current.setForegroundRecoveryNotice({
      kind: "outcome",
      message: "Latest production snapshot received.",
      autoDismiss: true,
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(5_999); });
    expect(result.current.foregroundRecoveryNotice?.kind).toBe("outcome");
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(result.current.foregroundRecoveryNotice).toBeNull();
    unmount();
    vi.useRealTimers();
  });

  it("does not dismiss a new failure or a run-control outcome with an old success timer", async () => {
    useStableFakeTimers();
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    act(() => result.current.setForegroundRecoveryNotice({
      kind: "outcome", message: "Recovered.", autoDismiss: true,
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(3_000); });
    act(() => result.current.setForegroundRecoveryNotice({
      kind: "failed", message: "Recovery failed.",
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(result.current.foregroundRecoveryNotice?.kind).toBe("failed");
    act(() => result.current.setForegroundRecoveryNotice({
      kind: "outcome", message: "Stop was not applied.",
    }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    expect(result.current.foregroundRecoveryNotice?.message).toBe("Stop was not applied.");
    unmount();
    vi.useRealTimers();
  });

  it("continues retrying failed recovery at a capped interval until disposed", async () => {
    useStableFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const recover = vi.fn<() => Promise<boolean>>().mockResolvedValue(false);
    const register = vi.fn(() => vi.fn());
    const registration = result.current.registerForegroundRecovery({ register }, recover);
    await registration.reconcile();
    expect(recover).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_200);
    expect(recover).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(12_000);
    expect(recover).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(recover.mock.calls.length).toBeGreaterThan(4);
    const attemptsBeforeDispose = recover.mock.calls.length;
    registration.dispose();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(recover).toHaveBeenCalledTimes(attemptsBeforeDispose);
    unmount();
    vi.useRealTimers();
  });

  it("surfaces unexpected recovery exceptions and retains a safe retry path", async () => {
    useStableFakeTimers();
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const recover = vi.fn<() => Promise<boolean>>()
      .mockRejectedValue(new Error("private implementation detail"));
    const registration = result.current.registerForegroundRecovery(
      { register: () => () => undefined },
      recover,
    );

    await act(async () => {
      expect(await registration.reconcile()).toBe(false);
    });
    expect(result.current.foregroundRecoveryNotice?.kind).toBe("failed");
    expect(result.current.foregroundRecoveryNotice?.message).toContain("Retry recovery");
    expect(result.current.foregroundRecoveryNotice?.message).not.toContain("private implementation detail");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_200);
    });
    expect(recover).toHaveBeenCalledTimes(2);

    registration.dispose();
    unmount();
    vi.useRealTimers();
  });

  it("records an in-progress wake attempt before its recovery pull resolves", async () => {
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    let finish!: (value: boolean) => void;
    const recover = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; }));
    const recordDiagnostic = vi.fn();
    const registration = result.current.registerForegroundRecovery(
      { register: () => () => undefined },
      recover,
      recordDiagnostic,
    );

    let pending!: Promise<boolean>;
    act(() => {
      pending = registration.reconcile();
    });
    await waitFor(() => expect(recordDiagnostic).toHaveBeenCalledTimes(1));
    expect(recordDiagnostic).toHaveBeenCalledWith(expect.objectContaining({
      attempts: 1,
      trigger: "manual",
      outcome: "in-progress",
    }));

    finish(true);
    await act(async () => {
      await pending;
    });
    expect(recordDiagnostic).toHaveBeenLastCalledWith(expect.objectContaining({
      attempts: 1,
      trigger: "manual",
      outcome: "success",
    }));

    registration.dispose();
    unmount();
  });

  it("does not let an older successful pull settle a new offline/wake boundary", async () => {
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    let finish!: (value: boolean) => void;
    let firstIsCurrent!: () => boolean;
    const recover = vi.fn()
      .mockImplementationOnce(({ isCurrent }) => {
        firstIsCurrent = isCurrent;
        return new Promise<boolean>((resolve) => { finish = resolve; });
      })
      .mockResolvedValue(true);
    const registration = result.current.registerForegroundRecovery({ register: () => () => {} }, recover);
    const first = registration.reconcile();
    expect(firstIsCurrent()).toBe(true);
    window.dispatchEvent(new Event("offline"));
    window.dispatchEvent(new Event("online"));
    expect(firstIsCurrent()).toBe(false);
    finish(true);
    await first;
    expect(recover).toHaveBeenCalledTimes(2);
    registration.dispose();
    unmount();
  });

  it("restarts an expired recovery on foreground when visibility change was missed", async () => {
    const now = Date.now();
    const dateNow = vi.spyOn(Date, "now").mockReturnValue(now);
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const attempts: ForegroundRecoveryAttemptContext[] = [];
    let foregroundRun!: () => Promise<boolean>;
    const scheduler = {
      register: (task: { run: () => boolean | Promise<boolean> }) => {
        foregroundRun = () => Promise.resolve(task.run());
        return () => {};
      },
    };
    const recover = vi.fn(async (context: ForegroundRecoveryAttemptContext) => {
      attempts.push(context);
      if (attempts.length === 1) {
        await new Promise<void>((resolve) => {
          context.signal.addEventListener("abort", () => resolve(), { once: true });
        });
        context.classify("cancelled");
        return false;
      }
      return !context.signal.aborted;
    });
    const registration = result.current.registerForegroundRecovery(scheduler, recover);
    const firstWake = registration.reconcile();
    await Promise.resolve();
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.signal.aborted).toBe(false);

    dateNow.mockReturnValue(now + FOREGROUND_RECOVERY_TIMEOUT_MS);
    await expect(foregroundRun()).resolves.toBe(true);
    await expect(firstWake).resolves.toBe(true);
    expect(attempts).toHaveLength(2);
    expect(attempts[0]!.signal.aborted).toBe(true);
    expect(attempts[1]!.signal.aborted).toBe(false);

    registration.dispose();
    unmount();
    dateNow.mockRestore();
  });

  it("coalesces duplicate wakes, clears retries on success and never retries permanent failures", async () => {
    useStableFakeTimers();
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const register = vi.fn(() => vi.fn());
    const recover = vi.fn<() => Promise<boolean>>().mockResolvedValueOnce(false).mockResolvedValue(true);
    const registration = result.current.registerForegroundRecovery({ register }, recover);
    await Promise.all([registration.reconcile(), registration.reconcile(), registration.reconcile()]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(recover).toHaveBeenCalledTimes(2);
    registration.dispose();
    const permanent = vi.fn(async ({ classify }) => { classify("non-retryable-http"); return false; });
    const rejected = result.current.registerForegroundRecovery({ register }, permanent);
    await Promise.all([rejected.reconcile(), rejected.reconcile(), rejected.reconcile()]);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(permanent).toHaveBeenCalledTimes(1);
    rejected.dispose();
    unmount();
    vi.useRealTimers();
  });

  it("cancels an obsolete in-flight read on offline and permits one fresh reconnect read", async () => {
    const { result, unmount } = renderHook(() => useHomeSyncCoordination());
    const attempts: ForegroundRecoveryAttemptContext[] = [];
    const recover = vi.fn(async (context: ForegroundRecoveryAttemptContext) => {
      attempts.push(context);
      if (attempts.length === 1) {
        await new Promise<void>((resolve) => context.signal.addEventListener("abort", () => resolve(), { once: true }));
        expect(context.isCurrent()).toBe(false);
        context.classify("cancelled");
        return false;
      }
      expect(context.signal.aborted).toBe(false);
      return true;
    });
    const registration = result.current.registerForegroundRecovery({ register: () => () => {} }, recover);
    const first = registration.reconcile();
    window.dispatchEvent(new Event("offline"));
    expect(attempts[0].signal.aborted).toBe(true);
    const reconnect = registration.reconcile("online");
    expect(await first).toBe(true);
    expect(await reconnect).toBe(true);
    expect(recover).toHaveBeenCalledTimes(2);
    registration.dispose();
    expect(attempts[1].signal.aborted).toBe(true);
    unmount();
  });

  it("serializes today writes with epoch, snapshot, and queue age", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { result } = renderHook(() => useHomeSyncCoordination());
    const payload = { dayState: { date: "2026-09-08", runs: [], currentIndex: 0 } } as never;

    await result.current.writeToday({
      payload,
      clientId: "client-a",
      snapshotId: "snapshot-a",
      epoch: 7,
      queuedAtEpoch: 1234,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain("/api/sync/today?today=");
    expect(url).toContain("&epoch=7");
    expect(init.method).toBe("PUT");
    expect(init.keepalive).toBe(true);
    expect(init.signal.aborted).toBe(false);
    expect(JSON.parse(init.body)).toEqual({
      senderId: "client-a",
      payload,
      snapshotId: "snapshot-a",
      syncMeta: { queuedAt: 1234 },
    });
  });
});
