import { describe, expect, it, vi } from "vitest";
import { createStationActivityCache } from "./stationActivityCache";

describe("station activity evidence cache", () => {
  it("isolates run/date/scope and expires at one second without refreshing on hits", async () => {
    let now = 0;
    const load = vi.fn(async () => []);
    const cache = createStationActivityCache(load, () => now);
    await cache.read("live", "2026-10-23", "one");
    now = 999;
    await cache.read("live", "2026-10-23", "one");
    expect(load).toHaveBeenCalledTimes(1);
    await cache.read("sandbox", "2026-10-23", "one");
    await cache.read("live", "2026-10-24", "one");
    await cache.read("live", "2026-10-23", "two");
    now = 1_000;
    await cache.read("live", "2026-10-23", "one");
    expect(load).toHaveBeenCalledTimes(5);
  });

  it("evicts the oldest entry at capacity and invalidates only the selected scope/date", async () => {
    const load = vi.fn(async () => []);
    const cache = createStationActivityCache(load, () => 0);
    for (let i = 0; i < 257; i++) await cache.read("live", "2026-10-23", String(i));
    await cache.read("live", "2026-10-23", "1");
    expect(load).toHaveBeenCalledTimes(257);
    await cache.read("live", "2026-10-23", "0");
    expect(load).toHaveBeenCalledTimes(258);
    await cache.read("sandbox", "2026-10-23", "scope");
    await cache.read("live", "2026-10-24", "date");
    cache.invalidate("live", "2026-10-23");
    await cache.read("live", "2026-10-23", "0");
    await cache.read("sandbox", "2026-10-23", "scope");
    await cache.read("live", "2026-10-24", "date");
    expect(load).toHaveBeenCalledTimes(261);
    cache.clear();
    await cache.read("sandbox", "2026-10-23", "scope");
    expect(load).toHaveBeenCalledTimes(262);
  });

  it("rejects expired read failures, never serves stale evidence, and permits recovery", async () => {
    let now = 0;
    const load = vi.fn<() => Promise<string[]>>().mockResolvedValueOnce(["confirmed"])
      .mockRejectedValueOnce(new Error("fixture read unavailable")).mockResolvedValueOnce([]);
    const cache = createStationActivityCache(load, () => now);
    expect(await cache.read("live", "2026-10-23", "one")).toEqual(["confirmed"]);
    now = 1_000;
    await expect(cache.read("live", "2026-10-23", "one")).rejects.toThrow("fixture read unavailable");
    expect(await cache.read("live", "2026-10-23", "one")).toEqual([]);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it("shares one in-flight load for concurrent reads of the same key", async () => {
    let finish!: (rows: string[]) => void;
    const load = vi.fn<() => Promise<string[]>>()
      .mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const cache = createStationActivityCache(load, () => 0);
    const reads = [
      cache.read("live", "2026-10-23", "one"),
      cache.read("live", "2026-10-23", "one"),
      cache.read("live", "2026-10-23", "one"),
    ];
    expect(load).toHaveBeenCalledTimes(0);
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    finish(["confirmed"]);
    await expect(Promise.all(reads)).resolves.toEqual([
      ["confirmed"],
      ["confirmed"],
      ["confirmed"],
    ]);
    expect(await cache.read("live", "2026-10-23", "one")).toEqual(["confirmed"]);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("limits a distinct-key wake burst while deduplicating repeated keys", async () => {
    let activeLoads = 0;
    let peakConcurrentLoads = 0;
    const load = vi.fn(async (
      _scope: "live" | "sandbox",
      _date: string,
      runId: string,
    ) => {
      activeLoads += 1;
      peakConcurrentLoads = Math.max(peakConcurrentLoads, activeLoads);
      await Promise.resolve();
      activeLoads -= 1;
      return [runId];
    });
    const cache = createStationActivityCache(load, () => 0);
    const distinctKeys = 32;
    const reads = Array.from({ length: distinctKeys }, (_, index) => {
      const runId = `wake-run-${index}`;
      return [
        cache.read("live", "2026-12-04", runId),
        cache.read("live", "2026-12-04", runId),
      ];
    }).flat();

    const results = await Promise.all(reads);

    expect(results).toHaveLength(distinctKeys * 2);
    expect(load).toHaveBeenCalledTimes(distinctKeys);
    expect(peakConcurrentLoads).toBe(1);
  });

  it("shares concurrent failures without caching them and allows a retry", async () => {
    let fail!: (error: Error) => void;
    const load = vi.fn<() => Promise<string[]>>()
      .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }))
      .mockResolvedValueOnce(["recovered"]);
    const cache = createStationActivityCache(load, () => 0);
    const reads = [
      cache.read("live", "2026-10-23", "one"),
      cache.read("live", "2026-10-23", "one"),
    ];
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);
    fail(new Error("fixture read unavailable"));
    await expect(Promise.all(reads)).rejects.toThrow("fixture read unavailable");
    await expect(cache.read("live", "2026-10-23", "one")).resolves.toEqual(["recovered"]);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it.each(["invalidate", "clear"] as const)("does not repopulate stale evidence after an in-flight %s", async (operation) => {
    let finishOld!: (rows: string[]) => void;
    let finishNew!: (rows: string[]) => void;
    const load = vi.fn<() => Promise<string[]>>()
      .mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishNew = resolve; }));
    const cache = createStationActivityCache(load, () => 0);
    const pending = cache.read("live", "2026-10-23", "one");
    if (operation === "clear") cache.clear();
    else cache.invalidate("live", "2026-10-23");
    const freshPending = cache.read("live", "2026-10-23", "one");
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(1);

    finishOld(["old-confirmation"]);
    await pending;
    await Promise.resolve();
    expect(load).toHaveBeenCalledTimes(2);
    finishNew(["new-confirmation"]);
    await expect(freshPending).resolves.toEqual(["new-confirmation"]);
    expect(await cache.read("live", "2026-10-23", "one")).toEqual(["new-confirmation"]);
    expect(load).toHaveBeenCalledTimes(2);
  });
});
