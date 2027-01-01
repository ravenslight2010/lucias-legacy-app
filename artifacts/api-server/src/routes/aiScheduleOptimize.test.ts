import { describe, expect, it } from "vitest";
import {
  optimizeSchedule, toScheduleOptions, toScheduleRules, toScheduleRuns, validateScheduleBody,
} from "./aiScheduleOptimize";

const run = (id: string, toppings: string[]) => ({
  id, label: id, brand: "A", flavor: id, allergen: "none", dieType: "16in", sauce: "red", toppings,
});
const minutes = { fast: 4, average: 30, sauce: 5, die: 10, allergen: 60 };

describe("schedule-order request", () => {
  it("carries changeover inputs and the factory minutes into the suggestion", () => {
    const body = validateScheduleBody({
      runs: [run("big", ["cheese", "ham"]), run("small", ["cheese"])],
      changeoverMinutes: minutes,
      precedingRun: run("live", ["cheese"]),
    });
    if (!body.ok) throw new Error(body.error);
    const result = optimizeSchedule(
      toScheduleRuns(body.data), toScheduleRules(body.data), toScheduleOptions(body.data),
    );
    expect(result.order).toEqual(["small", "big"]);
    expect([result.before.changeoverMinutes, result.after.changeoverMinutes]).toEqual([34, 8]);
  });

  it("still accepts older clients and rejects out-of-range minutes", () => {
    const { sauce: _s, toppings: _t, ...old } = run("a", []);
    expect(validateScheduleBody({ runs: [old] }).ok).toBe(true);
    expect(validateScheduleBody({ runs: [old], changeoverMinutes: { ...minutes, die: 241 } }).ok).toBe(false);
  });
});
