import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  advanceCaseDueAtAfterTick,
  clampWebPeriodMs,
  dueCaseIntervals,
  capCaseExpectedRawByDueIntervals,
} from "./autoTrackEngine";

describe("web timer period clamping", () => {
  it("keeps every valid positive finite period within the documented bounds", () => {
    const validPeriodMs = fc.double({
      min: Number.MIN_VALUE,
      max: Number.MAX_VALUE,
      noNaN: true,
      noDefaultInfinity: true,
    });

    fc.assert(
      fc.property(validPeriodMs, (periodMs) => {
        const clampedPeriodMs = clampWebPeriodMs(periodMs);
        expect(clampedPeriodMs).toBeGreaterThanOrEqual(1_000);
        expect(clampedPeriodMs).toBeLessThanOrEqual(60 * 60 * 1_000);
      }),
      { numRuns: 500 },
    );
  });

  it("uses the one-hour fallback for invalid periods", () => {
    const invalidPeriodMs = fc.oneof(
      fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY),
      fc.double({
        min: -Number.MAX_VALUE,
        max: 0,
        noNaN: true,
        noDefaultInfinity: true,
      }),
    );

    fc.assert(
      fc.property(invalidPeriodMs, (periodMs) => {
        expect(clampWebPeriodMs(periodMs)).toBe(60 * 60 * 1_000);
      }),
      { numRuns: 500 },
    );
  });

  it("clamps exact and neighboring bounds explicitly", () => {
    expect(clampWebPeriodMs(0)).toBe(60 * 60 * 1_000);
    expect(clampWebPeriodMs(1)).toBe(1_000);
    expect(clampWebPeriodMs(999)).toBe(1_000);
    expect(clampWebPeriodMs(1_000)).toBe(1_000);
    expect(clampWebPeriodMs(1_001)).toBe(1_001);
    expect(clampWebPeriodMs(60 * 60 * 1_000)).toBe(60 * 60 * 1_000);
    expect(clampWebPeriodMs(60 * 60 * 1_000 + 1)).toBe(60 * 60 * 1_000);
    expect(clampWebPeriodMs(Number.NaN)).toBe(60 * 60 * 1_000);
    expect(clampWebPeriodMs(Number.POSITIVE_INFINITY)).toBe(60 * 60 * 1_000);
    expect(clampWebPeriodMs(Number.NEGATIVE_INFINITY)).toBe(60 * 60 * 1_000);
  });
});

describe("case due interval arithmetic", () => {
  it("advances to the earliest phase-aligned deadline after any elapsed intervals", () => {
    const inputArbitrary = fc.integer({ min: 1, max: 60_000 }).chain((periodMs) =>
      fc.tuple(
        fc.integer({ min: 1, max: 1_000_000_000_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: periodMs - 1 }),
      ).map(([scheduledDueAtMs, elapsedIntervals, remainderMs]) => ({
        scheduledDueAtMs,
        periodMs,
        nowMs: scheduledDueAtMs + elapsedIntervals * periodMs + remainderMs,
        elapsedIntervals,
      })),
    );

    fc.assert(
      fc.property(inputArbitrary, ({
        scheduledDueAtMs,
        periodMs,
        nowMs,
        elapsedIntervals,
      }) => {
        const intervals = dueCaseIntervals(scheduledDueAtMs, nowMs, periodMs);
        const nextDueAtMs = advanceCaseDueAtAfterTick(
          scheduledDueAtMs,
          nowMs,
          periodMs,
        );

        expect(intervals).toBe(elapsedIntervals + 1);
        expect(nextDueAtMs).toBeGreaterThan(nowMs);
        expect((nextDueAtMs - scheduledDueAtMs) % periodMs).toBe(0);
        expect(nextDueAtMs - periodMs).toBeLessThanOrEqual(nowMs);
      }),
      { numRuns: 500 },
    );
  });

  it("does not advance before the scheduled deadline", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1_000_000, max: 1_000_000_000_000 }),
        fc.integer({ min: 1, max: 60_000 }),
        fc.integer({ min: 1, max: 999_999 }),
        (scheduledDueAtMs, periodMs, leadMs) => {
          const nowMs = scheduledDueAtMs - leadMs;
          expect(dueCaseIntervals(scheduledDueAtMs, nowMs, periodMs)).toBe(0);
          expect(
            advanceCaseDueAtAfterTick(scheduledDueAtMs, nowMs, periodMs),
          ).toBe(scheduledDueAtMs);
        },
      ),
      { numRuns: 500 },
    );
  });

  it("uses a one-period fallback only when the scheduled deadline is invalid", () => {
    expect(advanceCaseDueAtAfterTick(Number.NaN, 10_000, 2_000)).toBe(12_000);
    expect(advanceCaseDueAtAfterTick(1_000, 10_000, 0)).toBe(1_000);
    expect(dueCaseIntervals(0, 10_000, 2_000)).toBe(0);
  });
});

describe("case projection due-interval cap", () => {
  it("never exceeds the raw estimate or the due-interval allowance", () => {
    const inputArbitrary = fc.integer({ min: 1, max: 60_000 }).chain((periodMs) =>
      fc.tuple(
        fc.integer({ min: 1, max: 1_000_000_000 }),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: periodMs - 1 }),
        fc.integer({ min: 0, max: 100_000 }),
        fc.integer({ min: 0, max: 100_000 }),
      ).map(([
        nextDueAtMs,
        elapsedIntervals,
        remainderMs,
        previousExpected,
        expectedRaw,
      ]) => ({
        periodMs,
        nextDueAtMs,
        nowMs: nextDueAtMs + elapsedIntervals * periodMs + remainderMs,
        previousExpected,
        expectedRaw,
        elapsedIntervals,
      })),
    );

    fc.assert(
      fc.property(inputArbitrary, ({
        periodMs,
        nextDueAtMs,
        nowMs,
        previousExpected,
        expectedRaw,
        elapsedIntervals,
      }) => {
        const projected = capCaseExpectedRawByDueIntervals({
          previousExpected,
          expectedRaw,
          nextDueAtMs,
          nowMs,
          periodMs,
        });

        expect(projected).toBeLessThanOrEqual(expectedRaw);
        expect(projected).toBeLessThanOrEqual(
          previousExpected + elapsedIntervals + 1,
        );
      }),
      { numRuns: 500 },
    );
  });
});
