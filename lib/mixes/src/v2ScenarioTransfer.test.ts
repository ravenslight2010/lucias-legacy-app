import { describe, expect, it } from "vitest";
import { buildMixPlan, daysUntil, normalizeMix, type MixScheduledRun } from "./index";

// Scenario source: v2/core/mix-plan.test.mjs. These assertions deliberately
// retain V1's 15% loss + 20lb startup and name-based matching, not V2's ledger.
const today = "2026-03-07";
const mix = (changes = {}) => normalizeMix({
  id: "transfer-mix", name: "Transfer mix", brand: "Example",
  flavor: "Plain", batchSize: 10, daysEarly: 2, enabled: true,
  components: [{ ingredient: "Flour", perPizza: 0.5 }],
  ...changes,
})!;
const run = (date = today, changes = {}): MixScheduledRun => ({
  date, brand: "Example", flavor: "Plain", pizzas: 20, cases: 2, ...changes,
});

describe("V2 scenario transfer through the real V1 mix planner", () => {
  it("includes both make-day boundaries across daylight saving without mutating inputs", () => {
    const args = { today, mixes: [mix()], runs: [
      run("2026-03-06"), run(today), run("2026-03-09"), run("2026-03-10"),
    ] };
    const before = structuredClone(args);
    expect(buildMixPlan(args).map(group => group.date)).toEqual([today, "2026-03-09"]);
    expect(daysUntil("2026-03-09", today)).toBe(2);
    expect(args).toEqual(before);
  });

  it("subtracts prepared pounds once after combining repeated product runs", () => {
    const [group] = buildMixPlan({
      today, mixes: [mix({ amountAlreadyMade: 5 })], runs: [run(), run()],
    });
    expect(group.runs).toHaveLength(1);
    const entry = group.runs[0].mixes[0];
    expect(entry.components[0].lbs).toBe(1.25);
    expect(entry.totalLbs).toBeCloseTo(1.25 * 1.15 + 20);
    expect(entry.remainingLbs).toBeCloseTo(1.25 * 1.15 + 20 - 5);
    expect(entry.batches).toBeCloseTo(entry.remainingLbs / 10);
  });

  it("never makes negative remaining pounds when already-prepared stock exceeds need", () => {
    const [group] = buildMixPlan({
      today, mixes: [mix({ amountAlreadyMade: 100 })], runs: [run()],
    });
    expect(group.runs[0].mixes[0]).toMatchObject({ remainingLbs: 0, batches: 0 });
  });

  it("omits disabled mixes and unrelated products rather than inventing links", () => {
    expect(buildMixPlan({ today, mixes: [mix({ enabled: false })], runs: [run()] })).toEqual([]);
    expect(buildMixPlan({ today, mixes: [mix()], runs: [run(today, { brand: "Other" })] })).toEqual([]);
  });

  it("keeps absent quantities visible instead of inventing a batch size", () => {
    const [group] = buildMixPlan({
      today, mixes: [mix({ batchSize: 0, components: [{ ingredient: "Flour", perPizza: 0 }] })],
      runs: [run()],
    });
    expect(group.runs[0].mixes[0]).toMatchObject({ missingAmounts: true, batches: 0 });
    expect(group.runs[0].mixes[0].components[0].lbs).toBe(0);
  });
});
