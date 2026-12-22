import { describe, expect, it } from "vitest";
import { summarizeScheduledDay } from "./scheduledDaySummary";

const doc = {
  dayState: {
    runs: [
      { id: "a", brand: "Acme", flavor: "Cheese", subTab: "crusts" },
      { id: "b", brand: "Acme", flavor: "Pepperoni", startedAt: 5 },
    ],
    breaks: [
      { slot: 1, enabled: true, durationMin: 30 },
      { slot: 2, enabled: false, durationMin: 30 },
    ],
  },
  runValues: {
    a: { casesNeeded: 100, dieType: "12in", allergen: "egg", pizzasPerCase: 12, approxLineSpeed: 120, freezerTime: "25", pressOvenMin: 0 },
    b: { casesNeeded: "50", crustsPerCycle: 4, cycleSpeed: 30, speedAdjustment: 0.92 },
  },
};

describe("summarizeScheduledDay", () => {
  it("returns only date, count, revision and breaks when runs are not requested", () => {
    const s = summarizeScheduledDay("2030-03-12", doc, 7, false);
    expect(s).toEqual({
      date: "2030-03-12",
      runCount: 2,
      revision: 7,
      breaks: [
        { enabled: true, durationMin: 30 },
        { enabled: false, durationMin: 30 },
      ],
    });
  });

  it("returns planning values per run, with mode, allergen and started flags", () => {
    const s = summarizeScheduledDay("2030-03-12", doc, 7, true);
    expect(s.runs).toHaveLength(2);
    expect(s.runs![0]).toMatchObject({
      id: "a", mode: "crusts", allergen: "egg", casesNeeded: 100, dieType: "12in", started: false,
    });
    expect(s.runs![0].plan).toEqual({
      pizzasPerCase: 12, approxLineSpeed: 120, crustsPerCycle: 0, cycleSpeed: 0, freezerTime: 25, pressOvenMin: 0, sauce: "", toppings: [],
    });
    expect(s.runs![1]).toMatchObject({ id: "b", mode: "dough", allergen: "none", casesNeeded: 50, started: true });
    expect(s.runs![1].plan.speedAdjustment).toBe(0.92);
  });

  it("uses positive temporary timing overrides and ignores zero overrides", () => {
    const summary = summarizeScheduledDay("2030-03-12", {
      dayState: { runs: [{ id: "overridden" }, { id: "zero" }] },
      runValues: {
        overridden: {
          cycleSpeed: 30,
          crustsPerCycle: 4,
          freezerTime: 45,
          tempCycleSpeed: 24,
          tempCrustsPerCycle: 6,
          tempFreezerTime: 38,
        },
        zero: {
          cycleSpeed: 30,
          crustsPerCycle: 4,
          freezerTime: 45,
          tempCycleSpeed: 0,
          tempCrustsPerCycle: 0,
          tempFreezerTime: 0,
        },
      },
    }, 1, true);

    expect(summary.runs?.[0].plan).toMatchObject({
      cycleSpeed: 24,
      crustsPerCycle: 6,
      freezerTime: 38,
    });
    expect(summary.runs?.[1].plan).toMatchObject({
      cycleSpeed: 30,
      crustsPerCycle: 4,
      freezerTime: 45,
    });
  });

  it("tolerates malformed documents and legacy break shapes", () => {
    expect(summarizeScheduledDay("2030-01-01", null, 0, true)).toEqual({ date: "2030-01-01", runCount: 0, revision: 0, breaks: [], runs: [] });
    const legacy = summarizeScheduledDay("2030-01-01", { dayState: { runs: [], breaks: { break1: 20 } } }, 1, false);
    expect(legacy.breaks).toEqual([]);
    const noValues = summarizeScheduledDay("2030-01-01", { dayState: { runs: [{ id: "x" }] } }, 1, true);
    expect(noValues.runs![0].casesNeeded).toBe(0);
    expect(noValues.runs![0].plan.pizzasPerCase).toBe(0);
  });

  it("returns the sauce name and a sorted, de-duplicated topping list for changeover planning", () => {
    const s = summarizeScheduledDay("2030-03-12", {
      dayState: { runs: [{ id: "a", brand: "A", flavor: "Supreme" }] },
      runValues: {
        a: {
          frontlineRecipeName: " Red Sauce ",
          app1Type: "Sausage",
          app2Type: "none",
          pep1Type: "Pepperoni",
          app1CheeseRecipe: [
            { ingredient: "Bacon", lbs: 4 },
            { ingredient: "Sausage", lbs: 2 },
            { ingredient: "Unused", lbs: 0 },
          ],
        },
      },
    }, 1, true);
    expect(s.runs![0].plan.sauce).toBe("Red Sauce");
    expect(s.runs![0].plan.toppings).toEqual(["bacon", "pepperoni", "sausage"]);
  });

  it("ignores suppressed pepperoni fields when the first applicator is combined", () => {
    const summary = summarizeScheduledDay("2030-03-12", {
      dayState: { runs: [{ id: "combined" }] },
      runValues: {
        combined: {
          pep1Type: "Pepperoni",
          pep1TypeB: "Italian Sausage",
          pep1Combined: true,
          pep2Type: "Bacon",
          pep2TypeB: "Ham",
        },
      },
    }, 1, true);

    expect(summary.runs?.[0].plan.toppings).toEqual(["italian sausage", "pepperoni"]);
  });

  it("ignores stale cheese recipe rows after an applicator type is cleared", () => {
    const summary = summarizeScheduledDay("2030-03-12", {
      dayState: { runs: [{ id: "cleared" }, { id: "active" }] },
      runValues: {
        cleared: {
          app1Type: "",
          app1CheeseRecipe: [{ ingredient: "Bacon", lbs: 4 }],
        },
        active: {
          app1Type: "Sausage",
          app1CheeseRecipe: [{ ingredient: "Bacon", lbs: 4 }],
        },
      },
    }, 1, true);

    expect(summary.runs?.map((run) => run.plan.toppings)).toEqual([[], ["bacon", "sausage"]]);
  });
});
