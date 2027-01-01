import { describe, expect, it } from "vitest";
import { buildScheduleInput, precedingScheduleRun } from "./aiSchedule";
import type { FormValues, RunMeta } from "./types";

const meta = (id: string, extra: Partial<RunMeta> = {}) =>
  ({ id, brand: "A", flavor: id, ...extra }) as RunMeta;

describe("schedule-order input", () => {
  it("sends the sauce, toppings, and die that decide a changeover", () => {
    const values = {
      allergen: "egg", dieType: "16in", frontlineRecipeName: " Red ",
      app1Type: "Cheese", pep1Type: "Pepperoni", app1CheeseRecipe: [{ ingredient: "Mozzarella", lbs: 4 }],
    } as unknown as FormValues;
    const [run] = buildScheduleInput({ nowMs: 0, runs: [meta("r1")], runValues: () => values });
    expect(run).toMatchObject({
      id: "r1", allergen: "egg", dieType: "16in", sauce: "Red",
      toppings: ["cheese", "mozzarella", "pepperoni"],
    });
  });

  it("finds the run ahead of the first pending one", () => {
    const done = meta("done", { startedAt: 1, endedAt: 2 });
    const live = meta("live", { startedAt: 3 });
    expect(precedingScheduleRun([done, live, meta("next")])?.id).toBe("live");
    expect(precedingScheduleRun([meta("next")])).toBeUndefined();
    expect(precedingScheduleRun([done])).toBeUndefined();
  });
});
