import { describe, expect, it } from "vitest";
import {
  HISTORY_POLL_BASE_MS,
  HISTORY_POLL_JITTER_MS,
  HISTORY_POLL_MAX_MS,
  historyPollJitterMs,
  nextHistoryPollDelayMs,
} from "./historyPollCadence";

describe("completed-history polling cadence", () => {
  it("starts at the base interval and backs off while snapshots stay unchanged", () => {
    expect(nextHistoryPollDelayMs(0)).toBe(HISTORY_POLL_BASE_MS);
    expect(nextHistoryPollDelayMs(1)).toBe(90_000);
    expect(nextHistoryPollDelayMs(2)).toBe(120_000);
    expect(nextHistoryPollDelayMs(3)).toBe(150_000);
    expect(nextHistoryPollDelayMs(4)).toBe(180_000);
    expect(nextHistoryPollDelayMs(5)).toBe(210_000);
    expect(nextHistoryPollDelayMs(6)).toBe(HISTORY_POLL_MAX_MS);
  });

  it("keeps the delay capped for a quiet facility", () => {
    expect(nextHistoryPollDelayMs(40)).toBe(HISTORY_POLL_MAX_MS);
    expect(nextHistoryPollDelayMs(Number.MAX_SAFE_INTEGER)).toBe(HISTORY_POLL_MAX_MS);
  });

  it("rejects malformed streak counters", () => {
    for (const malformed of [-1, 1.5, "3", null, Number.NaN]) {
      expect(() => nextHistoryPollDelayMs(malformed as number)).toThrow(TypeError);
    }
  });

  it("adds bounded jitter without changing the base delay", () => {
    expect(historyPollJitterMs(() => 0)).toBe(0);
    expect(historyPollJitterMs(() => 0.5)).toBe(HISTORY_POLL_JITTER_MS / 2);
    expect(historyPollJitterMs(() => 0.999999)).toBeLessThan(HISTORY_POLL_JITTER_MS);
    expect(() => historyPollJitterMs(() => 1)).toThrow(RangeError);
    expect(() => historyPollJitterMs(() => Number.NaN)).toThrow(RangeError);
  });
});
