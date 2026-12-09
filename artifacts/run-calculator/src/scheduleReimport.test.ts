import { describe, expect, it } from "vitest";
import { DEFAULT_VALUES, type FormValues, type RunMeta } from "./types";
import { reconcileScheduleReimport } from "./scheduleReimport";

function run(id: string, overrides: Partial<RunMeta> = {}): RunMeta {
  return {
    id,
    brand: "Test Brand",
    flavor: "Cheese",
    ...overrides,
  };
}

function values(casesNeeded: number): FormValues {
  return { ...DEFAULT_VALUES, casesNeeded } as FormValues;
}

describe("reconcileScheduleReimport", () => {
  it("replaces only untouched imported runs and preserves manual, started, and completed snapshots", () => {
    const existingRuns = [
      run("manual-pending"),
      run("imported-pending", { imported: true }),
      run("imported-started", { imported: true, startedAt: 10 }),
      run("imported-paused", { imported: true, startedAt: 20, pausedAt: 25 }),
      run("imported-completed", { imported: true, startedAt: 30, endedAt: 40 }),
    ];
    const existingValues = {
      "manual-pending": values(11),
      "imported-pending": values(22),
      "imported-started": values(33),
      "imported-paused": values(44),
      "imported-completed": values(55),
    };

    const result = reconcileScheduleReimport(existingRuns, existingValues);

    expect(result.keptRuns.map((item) => item.id)).toEqual([
      "manual-pending",
      "imported-started",
      "imported-paused",
      "imported-completed",
    ]);
    expect(Object.keys(result.keptRunValues)).toEqual([
      "manual-pending",
      "imported-started",
      "imported-paused",
      "imported-completed",
    ]);
    expect(result.keptRunValues["manual-pending"]?.casesNeeded).toBe(11);
    expect(result.keptRunValues["imported-started"]?.casesNeeded).toBe(33);
    expect(result.keptRunValues["imported-paused"]?.casesNeeded).toBe(44);
    expect(result.keptRunValues["imported-completed"]?.casesNeeded).toBe(55);
    expect(result.droppedRunIds).toEqual(["imported-pending"]);
  });

  it("keeps an ended imported run even when its start timestamp is absent", () => {
    const result = reconcileScheduleReimport(
      [run("ended-import", { imported: true, endedAt: 50 })],
      { "ended-import": values(77) },
    );

    expect(result.keptRuns.map((item) => item.id)).toEqual(["ended-import"]);
    expect(result.keptRunValues["ended-import"]?.casesNeeded).toBe(77);
    expect(result.droppedRunIds).toEqual([]);
  });
});
