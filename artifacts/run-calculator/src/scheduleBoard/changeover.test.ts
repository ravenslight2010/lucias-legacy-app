import { describe, expect, it } from "vitest";
import { changeoverBetween, changeoversForDay, DEFAULT_CHANGEOVER_MINUTES, isChangeoverMinutes, normalizeChangeoverMinutes } from "./changeover";
import { computeDayClocks, type BoardRun } from "./dayClocks";

function run(id: string, o: { toppings?: string[]; sauce?: string; die?: string; allergen?: string } = {}): BoardRun {
  return {
    id, brand: "B", flavor: id, casesNeeded: 100,
    dieType: o.die ?? "12in", allergen: o.allergen ?? "none", mode: "dough",
    plan: {
      pizzasPerCase: 12, approxLineSpeed: 0, crustsPerCycle: 4, cycleSpeed: 30, speedAdjustment: 1, freezerTime: 30,
      sauce: o.sauce ?? "Red", toppings: o.toppings ?? [],
    },
  };
}

describe("changeoverBetween", () => {
  it("sausage to meat lover is fast: nothing to clear out", () => {
    const c = changeoverBetween(run("a", { toppings: ["sausage"] }), run("b", { toppings: ["sausage", "bacon", "pepperoni"] }));
    expect(c.minutes).toBe(10);
    expect(c.reasons).toContain("toppings carried over");
  });

  it("meat lover to supreme is average: bacon has to come out", () => {
    const c = changeoverBetween(
      run("a", { toppings: ["bacon", "pepperoni", "sausage"] }),
      run("b", { toppings: ["pepperoni", "sausage", "fajita mix"] }),
    );
    expect(c.minutes).toBe(15);
    expect(c.reasons).toContain("toppings cleared out");
  });

  it("falls back to average when toppings are unknown", () => {
    const c = changeoverBetween(run("a"), run("b", { toppings: ["sausage"] }));
    expect(c.minutes).toBe(15);
    expect(c.reasons).toContain("toppings unknown");
  });

  it("adds 5 for sauce, up to 10 for die, and the longer one covers both", () => {
    const t = { toppings: ["sausage"] };
    expect(changeoverBetween(run("a", t), run("b", { ...t, sauce: "White" })).minutes).toBe(15);
    expect(changeoverBetween(run("a", t), run("b", { ...t, die: "16in" })).minutes).toBe(20);
    expect(changeoverBetween(run("a", t), run("b", { ...t, sauce: "White", die: "16in" })).minutes).toBe(20);
  });

  it("deep cleans only for allergen to a different allergen or allergen to none", () => {
    const t = { toppings: ["sausage"] };
    expect(changeoverBetween(run("a", { ...t, allergen: "egg" }), run("b", { ...t, allergen: "soy" })).minutes).toBe(60);
    expect(changeoverBetween(run("a", { ...t, allergen: "egg" }), run("b", t)).minutes).toBe(60);
    expect(changeoverBetween(run("a", t), run("b", { ...t, allergen: "egg" })).minutes).toBe(10);
    expect(changeoverBetween(run("a", { ...t, allergen: "egg" }), run("b", { ...t, allergen: "egg" })).minutes).toBe(10);
  });

  it("allergen deep clean replaces the die and sauce extras", () => {
    const c = changeoverBetween(run("a", { allergen: "egg" }), run("b", { allergen: "soy", die: "16in", sauce: "White" }));
    expect(c.minutes).toBe(60);
    expect(c.reasons).toEqual(["allergen deep clean"]);
  });
});

describe("day line stop", () => {
  it("moves the line stop by the gaps between runs, and a single run has none", () => {
    const opts = { productionStartMin: 420, lineStopTargetMin: 1155 };
    const a = run("a", { toppings: ["sausage"] });
    const b = run("b", { toppings: ["sausage"], die: "16in" });
    expect(changeoversForDay([a])).toEqual([]);
    const solo = computeDayClocks([a], undefined, opts);
    const both = computeDayClocks([a, b], undefined, opts);
    expect(solo.changeoverMin).toBe(0);
    expect(both.changeoverMin).toBe(20);
    expect(both.lineStopMin! - solo.lineStopMin! - both.productionMin + solo.productionMin).toBe(20);
  });
});

describe("changeover settings", () => {
  it("accepts only whole minutes from 0 to 240 for every field", () => {
    expect(isChangeoverMinutes(DEFAULT_CHANGEOVER_MINUTES)).toBe(true);
    expect(isChangeoverMinutes({ ...DEFAULT_CHANGEOVER_MINUTES, die: -1 })).toBe(false);
    expect(isChangeoverMinutes({ ...DEFAULT_CHANGEOVER_MINUTES, die: 12.5 })).toBe(false);
    expect(isChangeoverMinutes({ ...DEFAULT_CHANGEOVER_MINUTES, allergen: 241 })).toBe(false);
    expect(isChangeoverMinutes({ fast: 10 })).toBe(false);
    expect(isChangeoverMinutes([])).toBe(false);
  });

  it("merges a partial or out-of-range saved value over the defaults", () => {
    expect(normalizeChangeoverMinutes(undefined)).toBeNull();
    expect(normalizeChangeoverMinutes({ fast: 8, die: 999, sauce: "x" })).toEqual({
      ...DEFAULT_CHANGEOVER_MINUTES, fast: 8, die: 240,
    });
  });

  it("uses custom minutes when computing a gap", () => {
    const custom = { ...DEFAULT_CHANGEOVER_MINUTES, fast: 7, allergen: 45 };
    const t = { toppings: ["sausage"] };
    expect(changeoverBetween(run("a", t), run("b", t), custom).minutes).toBe(7);
    expect(changeoverBetween(run("a", { ...t, allergen: "egg" }), run("b", t), custom).minutes).toBe(45);
  });
});
