// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  afterHomeOpening,
  hasHomeOpened,
  markHomeOpened,
  resetHomeOpeningForTests,
} from "./homeOpening";

describe("afterHomeOpening", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetHomeOpeningForTests();
  });
  afterEach(() => {
    vi.useRealTimers();
    resetHomeOpeningForTests();
  });

  it("waits for Home to open, then for the settle delay", () => {
    const warm = vi.fn();
    afterHomeOpening(warm, { settleDelayMs: 1_000 });
    vi.advanceTimersByTime(10_000);
    expect(warm).not.toHaveBeenCalled();

    markHomeOpened();
    expect(hasHomeOpened()).toBe(true);
    vi.advanceTimersByTime(999);
    expect(warm).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it("runs after the settle delay when Home already opened", () => {
    markHomeOpened();
    const warm = vi.fn();
    afterHomeOpening(warm, { settleDelayMs: 500 });
    vi.advanceTimersByTime(500);
    expect(warm).toHaveBeenCalledTimes(1);
  });

  it("never runs once cancelled, before or after Home opens", () => {
    const early = vi.fn();
    const cancelEarly = afterHomeOpening(early);
    cancelEarly();
    markHomeOpened();
    const late = vi.fn();
    const cancelLate = afterHomeOpening(late, { settleDelayMs: 1_000 });
    vi.advanceTimersByTime(500);
    cancelLate();
    vi.advanceTimersByTime(10_000);
    expect(early).not.toHaveBeenCalled();
    expect(late).not.toHaveBeenCalled();
  });

  it("marking Home opened twice runs each waiter once", () => {
    const warm = vi.fn();
    afterHomeOpening(warm, { settleDelayMs: 0 });
    markHomeOpened();
    markHomeOpened();
    vi.advanceTimersByTime(0);
    expect(warm).toHaveBeenCalledTimes(1);
  });
});
