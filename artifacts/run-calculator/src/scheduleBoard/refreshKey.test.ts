import { describe, expect, it } from "vitest";
import { buildScheduleBoardRefreshKey } from "./refreshKey";

const baseInput = {
  scheduleWriteAcknowledgementVersion: 1,
  scheduledDays: [{ date: "2030-03-12", revision: 4, runCount: 1 }],
  todayBreaks: [],
  todayRuns: [{ id: "run-a", brand: "Brand", flavor: "Cheese", subTab: "dough" }],
};
const values = {
  frontlineRecipeName: "Red Sauce",
  app1Type: "Sausage",
  app1CheeseRecipe: [{ ingredient: "Bacon", lbs: 2 }],
  pep1Combined: false,
  pep1Type: "Pepperoni",
  pep2Type: "Bacon",
  cycleSpeed: 20,
};

describe("buildScheduleBoardRefreshKey", () => {
  it("changes when adopted sauce or topping fields change", () => {
    const keyFor = (runValues: Record<string, unknown>) => buildScheduleBoardRefreshKey({
      ...baseInput,
      runValuesById: new Map([["run-a", runValues]]),
    });
    const initial = keyFor(values);

    expect(keyFor({ ...values, frontlineRecipeName: "White Sauce" })).not.toBe(initial);
    expect(keyFor({ ...values, app1Type: "Pepperoni" })).not.toBe(initial);
    expect(keyFor({ ...values, pep1Combined: true })).not.toBe(initial);
    expect(keyFor({ ...values, pep2Type: "Ham" })).not.toBe(initial);
    expect(keyFor({
      ...values,
      app1CheeseRecipe: [{ ingredient: "Bacon", lbs: 3 }],
    })).not.toBe(initial);
  });

  it("changes when the scheduled-day revision changes and tolerates malformed recipe rows", () => {
    const initial = buildScheduleBoardRefreshKey({
      ...baseInput,
      runValuesById: new Map([["run-a", values]]),
    });
    const newerDay = buildScheduleBoardRefreshKey({
      ...baseInput,
      scheduledDays: [{ date: "2030-03-12", revision: 5, runCount: 1 }],
      runValuesById: new Map([["run-a", values]]),
    });
    expect(newerDay).not.toBe(initial);

    expect(() => buildScheduleBoardRefreshKey({
      ...baseInput,
      runValuesById: new Map([["run-a", { ...values, app1CheeseRecipe: {} }]]),
    })).not.toThrow();
  });
});
