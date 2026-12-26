import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  createWallClockBookkeeping,
  getAutoTrackTiming,
  rearmWallClockTimers,
  tickWallClock,
  type AutoTrackTiming,
} from "./wallClockEngine";

const invalidTimingValue = fc.constantFrom(
  0,
  -1,
  Number.NaN,
  Number.POSITIVE_INFINITY,
  Number.NEGATIVE_INFINITY,
  undefined,
);

function tickInput(timing: AutoTrackTiming) {
  return {
    bookkeeping: createWallClockBookkeeping(),
    nowMs: 10_000,
    timing,
    runStatus: "running" as const,
    drainActive: false,
    packagingDrainActive: false,
    packagingAutoTrackActive: true,
    caseSuppressed: false,
    doughSuppressed: false,
    calc: { ppm: 60, perTray: 6, perBatch: 24, pressDone: false, casesInFreezer: 0, traysNeeded: 2, batchesNeeded: 2 },
    v: { pizzasPerCase: 12, casesPerSkid: 48, casesNeeded: 100, traysOnLine: 1, batchesReady: 1 },
    form: { skidsCompleted: 0, casesOnCurrentSkid: 0, traysOnLine: 1, batchesReady: 1 },
    expectedCasesRaw: 1,
    expectedCases: 1,
  };
}

describe("tickWallClock", () => {
  it("arms a fresh case timer without claiming before its cadence elapses", () => {
    const timing = getAutoTrackTiming(60, 12, 6, 24);
    const result = tickWallClock({
      bookkeeping: createWallClockBookkeeping(), nowMs: 1_000, timing, runStatus: "running",
      drainActive: false, packagingDrainActive: false, packagingAutoTrackActive: true,
      caseSuppressed: false, doughSuppressed: false,
      calc: { ppm: 60, perTray: 6, perBatch: 24, pressDone: false, casesInFreezer: 0, traysNeeded: 0, batchesNeeded: 0 },
      v: { pizzasPerCase: 12, casesPerSkid: 48, casesNeeded: 100, traysOnLine: 1, batchesReady: 1 },
      form: { skidsCompleted: 0, casesOnCurrentSkid: 0, traysOnLine: 1, batchesReady: 1 },
      expectedCasesRaw: 0, expectedCases: 0,
    });
    expect(result.next.caseNextDueMs).toBe(13_000);
    expect(result.events.find((event) => event.channel === "case")).toBeUndefined();
  });

  it("uses the shared case decision to increment a due case", () => {
    const timing = getAutoTrackTiming(60, 12, 6, 24);
    const result = tickWallClock({
      bookkeeping: { ...createWallClockBookkeeping(), caseNextDueMs: 1, lastExpectedCases: 0 },
      nowMs: 13_000, timing, runStatus: "running", drainActive: false, packagingDrainActive: false,
      packagingAutoTrackActive: true, caseSuppressed: false, doughSuppressed: false,
      calc: { ppm: 60, perTray: 6, perBatch: 24, pressDone: false, casesInFreezer: 0, traysNeeded: 0, batchesNeeded: 0 },
      v: { pizzasPerCase: 12, casesPerSkid: 48, casesNeeded: 100, traysOnLine: 1, batchesReady: 1 },
      form: { skidsCompleted: 0, casesOnCurrentSkid: 0, traysOnLine: 1, batchesReady: 1 },
      expectedCasesRaw: 1, expectedCases: 1,
    });
    expect(result.events.find((event) => event.channel === "case")?.mutations).toEqual([
      { field: "skidsCompleted", from: 0, to: 0 },
      { field: "casesOnCurrentSkid", from: 0, to: 1 },
    ]);
  });

  it("does not let phase-shifted raw production add an extra case during wake catch-up", () => {
    const timing = getAutoTrackTiming(100, 10, 6, 24);
    const result = tickWallClock({
      bookkeeping: { ...createWallClockBookkeeping(), caseNextDueMs: 12_000, lastExpectedCases: 46 },
      nowMs: 62_800, timing, runStatus: "running", drainActive: false, packagingDrainActive: false,
      packagingAutoTrackActive: true, caseSuppressed: false, doughSuppressed: false,
      calc: { ppm: 100, perTray: 6, perBatch: 24, pressDone: false, casesInFreezer: 0, traysNeeded: 0, batchesNeeded: 0 },
      v: { pizzasPerCase: 10, casesPerSkid: 48, casesNeeded: 100, traysOnLine: 1, batchesReady: 1 },
      form: { skidsCompleted: 0, casesOnCurrentSkid: 46, traysOnLine: 1, batchesReady: 1 },
      expectedCasesRaw: 56, expectedCases: 56,
    });
    expect(result.events.find((event) => event.channel === "case")?.mutations).toEqual([
      { field: "skidsCompleted", from: 0, to: 1 },
      { field: "casesOnCurrentSkid", from: 46, to: 7 },
    ]);
    expect(result.next.lastExpectedCases).toBe(55);
    expect(result.next.caseNextDueMs).toBe(66_000);
  });

  it("keeps every timer disabled for generated zero, negative, non-finite, or absent periods", () => {
    fc.assert(
      fc.property(invalidTimingValue, (invalidPeriod) => {
        const timing = {
          caseMs: invalidPeriod,
          trayMs: invalidPeriod,
          trayProductionMs: invalidPeriod,
          batchConsumptionMs: invalidPeriod,
          batchProductionMs: invalidPeriod,
          hopperMs: invalidPeriod,
        } as AutoTrackTiming;
        const input = {
          ...tickInput(timing),
          bookkeeping: {
            ...createWallClockBookkeeping(),
            caseNextDueMs: 1,
            trayProdNextDueMs: 1,
            trayConsNextDueMs: 1,
            batchProdNextDueMs: 1,
            batchConsNextDueMs: 1,
            hopperNextDueMs: 1,
          },
        };
        const result = tickWallClock(input);

        expect(result.events).toEqual([]);
        expect(result.next.caseNextDueMs).toBe(0);
        expect(result.next.trayProdNextDueMs).toBe(0);
        expect(result.next.trayConsNextDueMs).toBe(0);
        expect(result.next.batchProdNextDueMs).toBe(0);
        expect(result.next.batchConsNextDueMs).toBe(0);
        expect(result.next.hopperNextDueMs).toBe(0);

        const rearmed = rearmWallClockTimers(createWallClockBookkeeping(), 10_000, timing);
        expect(rearmed.caseNextDueMs).toBe(0);
        expect(rearmed.trayProdNextDueMs).toBe(0);
        expect(rearmed.trayConsNextDueMs).toBe(0);
        expect(rearmed.batchProdNextDueMs).toBe(0);
        expect(rearmed.batchConsNextDueMs).toBe(0);
        expect(rearmed.hopperNextDueMs).toBe(0);
      }),
      { numRuns: 50 },
    );
  });

  it("does not derive timers from invalid or absent production settings", () => {
    fc.assert(
      fc.property(invalidTimingValue, (invalidSetting) => {
        const invalidPpm = getAutoTrackTiming(invalidSetting, 12, 6, 24);
        expect(invalidPpm.caseMs).toBe(0);
        expect(invalidPpm.trayMs).toBe(0);
        expect(invalidPpm.batchConsumptionMs).toBe(0);
        expect(invalidPpm.batchProductionMs).toBe(0);

        const invalidCaseSize = getAutoTrackTiming(60, invalidSetting, 6, 24);
        expect(invalidCaseSize.caseMs).toBe(0);

        const invalidTrayRate = getAutoTrackTiming(60, 12, invalidSetting, 24);
        expect(invalidTrayRate.trayMs).toBe(0);
        expect(invalidTrayRate.trayProductionMs).toBe(0);

        const invalidBatchRate = getAutoTrackTiming(60, 12, 6, invalidSetting);
        expect(invalidBatchRate.batchConsumptionMs).toBe(0);
        expect(invalidBatchRate.batchProductionMs).toBe(0);

        const invalidHopper = getAutoTrackTiming(60, 12, 6, 24, { spinSec: 24, hopperSec: invalidSetting });
        expect(invalidHopper.hopperMs).toBe(0);
      }),
      { numRuns: 50 },
    );
    expect(getAutoTrackTiming(60, 12, 6, 24).hopperMs).toBe(0);
    expect(getAutoTrackTiming(60, 12, 6, 24, {}).hopperMs).toBe(0);
  });

  it("keeps valid batch production and consumption timers active independently", () => {
    const fullTiming = getAutoTrackTiming(60, 12, 6, 24);
    const productionOnly = tickWallClock({
      ...tickInput({ ...fullTiming, caseMs: 0, trayMs: 0, trayProductionMs: 0, batchConsumptionMs: 0, hopperMs: 0 }),
      bookkeeping: { ...createWallClockBookkeeping(), batchProdNextDueMs: 1 },
    });
    expect(productionOnly.events.map((event) => event.channel)).toContain("batch-produce");

    const consumptionOnly = tickWallClock({
      ...tickInput({ ...fullTiming, caseMs: 0, trayMs: 0, trayProductionMs: 0, batchProductionMs: 0, hopperMs: 0 }),
      bookkeeping: {
        ...createWallClockBookkeeping(),
        batchConsNextDueMs: 1,
        batchSeeded: true,
      },
    });
    expect(consumptionOnly.events.map((event) => event.channel)).toContain("batch-consume");
  });

  it("keeps valid tray production and consumption timers active independently", () => {
    const fullTiming = getAutoTrackTiming(60, 12, 6, 24);
    const productionOnly = tickWallClock({
      ...tickInput({ ...fullTiming, caseMs: 0, trayMs: 0, batchConsumptionMs: 0, batchProductionMs: 0, hopperMs: 0 }),
      bookkeeping: { ...createWallClockBookkeeping(), trayProdNextDueMs: 1 },
    });
    expect(productionOnly.events.map((event) => event.channel)).toContain("tray-produce");

    const consumptionOnly = tickWallClock({
      ...tickInput({ ...fullTiming, caseMs: 0, trayProductionMs: 0, batchConsumptionMs: 0, batchProductionMs: 0, hopperMs: 0 }),
      bookkeeping: {
        ...createWallClockBookkeeping(),
        trayConsNextDueMs: 1,
        traySeeded: true,
      },
    });
    expect(consumptionOnly.events.map((event) => event.channel)).toContain("tray-consume");
  });
});