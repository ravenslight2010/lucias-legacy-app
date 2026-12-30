// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { endSupervisorUnlock, startSupervisorUnlock, UNLOCK_IDLE_MS, useSupervisorUnlock } from "./supervisorUnlock";

describe("supervisor PIN unlock on screen", () => {
  const request = vi.fn(async () => new Response(null, { status: 204 }));
  beforeEach(() => { vi.useFakeTimers(); request.mockClear(); vi.stubGlobal("fetch", request); });
  afterEach(() => { act(() => endSupervisorUnlock()); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("ends after five idle minutes without renewing", async () => {
    const { result } = renderHook(() => useSupervisorUnlock());
    act(() => startSupervisorUnlock(["review-incidents"]));
    expect(result.current.capabilities).toEqual(["review-incidents"]);
    await act(() => vi.advanceTimersByTimeAsync(UNLOCK_IDLE_MS + 10_000));
    expect(result.current).toEqual({ active: false, capabilities: [] });
    expect(request.mock.calls.map((call: unknown[]) => call[0])).toEqual(["/api/supervisor-pin/end"]);
  });

  it("renews while the screen is being used", async () => {
    const { result } = renderHook(() => useSupervisorUnlock());
    act(() => startSupervisorUnlock(["review-incidents"]));
    for (let minute = 0; minute < 8; minute++) {
      await act(() => vi.advanceTimersByTimeAsync(60_000));
      act(() => { window.dispatchEvent(new Event("pointerdown")); });
    }
    expect(result.current.active).toBe(true);
    expect(request.mock.calls.some((call: unknown[]) => call[0] === "/api/supervisor-pin/renew")).toBe(true);
  });

  it("sends nothing on a tablet that never unlocked", async () => {
    await act(async () => { endSupervisorUnlock(); });
    expect(request).not.toHaveBeenCalled();
  });

  it("still ends an unlock left open before a reload", async () => {
    vi.resetModules();
    localStorage.setItem("run-calc-pin-unlock-open", "1");
    const reloaded = await import("./supervisorUnlock");
    await act(async () => { reloaded.endSupervisorUnlock(); });
    expect(request.mock.calls.map((call: unknown[]) => call[0])).toEqual(["/api/supervisor-pin/end"]);
  });

  it("does not throw when storage is blocked", async () => {
    vi.resetModules();
    const module = await import("./supervisorUnlock");
    const blocked = () => { throw new DOMException("blocked", "SecurityError"); };
    const spies = (["getItem", "setItem", "removeItem"] as const).map((name) =>
      vi.spyOn(Storage.prototype, name).mockImplementation(blocked));
    expect(() => module.endSupervisorUnlock()).not.toThrow();
    spies.forEach((spy) => spy.mockRestore());
  });
});
