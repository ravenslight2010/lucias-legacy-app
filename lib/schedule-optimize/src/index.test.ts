import { describe, it, expect } from "vitest";
import {
  optimizeSchedule,
  scheduleMetrics,
  countChangeovers,
  buildSchedulePromptBlock,
  type ScheduleRun,
} from "./index";
import type { ProductionRule } from "@workspace/production-rules";

function run(partial: Partial<ScheduleRun> & { id: string }): ScheduleRun {
  return {
    label: partial.label ?? `Run ${partial.id}`,
    brand: "BrandA",
    flavor: "Cheese",
    allergen: "none",
    dieType: "16in",
    ...partial,
  };
}

describe("countChangeovers", () => {
  it("counts adjacent brand/die changes", () => {
    const runs = [
      run({ id: "1", brand: "A", dieType: "16in" }),
      run({ id: "2", brand: "A", dieType: "16in" }),
      run({ id: "3", brand: "B", dieType: "16in" }),
      run({ id: "4", brand: "B", dieType: "12in" }),
    ];
    expect(countChangeovers(runs)).toBe(2);
  });

  it("is zero for a single run or empty list", () => {
    expect(countChangeovers([])).toBe(0);
    expect(countChangeovers([run({ id: "1" })])).toBe(0);
  });
});

describe("optimizeSchedule allergen ordering", () => {
  it("moves allergen runs to the end of the day", () => {
    const runs = [
      run({ id: "egg", brand: "A", allergen: "egg" }),
      run({ id: "none1", brand: "A", allergen: "none" }),
      run({ id: "none2", brand: "A", allergen: "none" }),
    ];
    const res = optimizeSchedule(runs);
    expect(res.order[res.order.length - 1]).toBe("egg");
    expect(res.after.allergenViolations).toBe(0);
    expect(res.changed).toBe(true);
    expect(res.improved).toBe(true);
  });

  it("groups allergens together and after all non-allergen runs", () => {
    const runs = [
      run({ id: "soy", brand: "A", allergen: "soy" }),
      run({ id: "none1", brand: "A", allergen: "none" }),
      run({ id: "egg", brand: "A", allergen: "egg" }),
      run({ id: "none2", brand: "A", allergen: "none" }),
    ];
    const res = optimizeSchedule(runs);
    const tier = res.ordered.map((r) => r.allergen);
    // non-allergen runs come first, allergen runs last
    expect(tier.slice(0, 2).every((a) => a === "none")).toBe(true);
    expect(tier.slice(2).every((a) => a !== "none")).toBe(true);
  });
});

describe("optimizeSchedule changeover grouping", () => {
  it("groups same brand together to cut changeovers", () => {
    const runs = [
      run({ id: "1", brand: "A", allergen: "none" }),
      run({ id: "2", brand: "B", allergen: "none" }),
      run({ id: "3", brand: "A", allergen: "none" }),
      run({ id: "4", brand: "B", allergen: "none" }),
    ];
    const before = scheduleMetrics(runs).changeovers;
    const res = optimizeSchedule(runs);
    expect(res.after.changeovers).toBeLessThan(before);
    expect(res.after.changeovers).toBe(1);
  });
});

describe("optimizeSchedule stability / no-op", () => {
  it("returns changed=false and improved=false when already optimal", () => {
    const runs = [
      run({ id: "1", brand: "A", allergen: "none" }),
      run({ id: "2", brand: "A", allergen: "none" }),
      run({ id: "3", brand: "A", allergen: "egg" }),
    ];
    const res = optimizeSchedule(runs);
    expect(res.changed).toBe(false);
    expect(res.improved).toBe(false);
  });

  it("does not mutate the input array", () => {
    const runs = [
      run({ id: "egg", allergen: "egg" }),
      run({ id: "none1", allergen: "none" }),
    ];
    const snapshot = runs.map((r) => r.id);
    optimizeSchedule(runs);
    expect(runs.map((r) => r.id)).toEqual(snapshot);
  });

  it("handles empty input", () => {
    const res = optimizeSchedule([]);
    expect(res.order).toEqual([]);
    expect(res.changed).toBe(false);
    expect(res.improved).toBe(false);
  });
});

describe("optimizeSchedule with production sequence rules", () => {
  const eggBeforeNoneRule: ProductionRule = {
    id: "r1",
    name: "Egg before none",
    type: "sequence",
    enforcement: "strict",
    enabled: true,
    attribute: "allergen",
    before: "egg",
    after: "none",
  };

  it("counts and resolves a sequence-rule violation by reordering", () => {
    const runs = [
      run({ id: "egg", allergen: "egg" }),
      run({ id: "none1", allergen: "none" }),
    ];
    expect(scheduleMetrics(runs, [eggBeforeNoneRule]).ruleViolations).toBe(1);
    const res = optimizeSchedule(runs, [eggBeforeNoneRule]);
    expect(res.after.ruleViolations).toBe(0);
  });
});

describe("buildSchedulePromptBlock", () => {
  it("includes counts and the suggested order", () => {
    const runs = [
      run({ id: "egg", label: "Run 1 · Caesar", allergen: "egg" }),
      run({ id: "none1", label: "Run 2 · Cheese", allergen: "none" }),
    ];
    const res = optimizeSchedule(runs);
    const block = buildSchedulePromptBlock(res);
    expect(block).toContain("Suggested run order:");
    expect(block).toContain("Run 2 · Cheese");
    expect(block).toContain("Run 1 · Caesar");
    expect(block).toContain("allergen: egg");
  });
});

describe("optimizeSchedule changeover minutes", () => {
  const plain = { sauce: "red", toppings: ["cheese"] };
  const minutesFor = (a: Partial<ScheduleRun>, b: Partial<ScheduleRun>) =>
    scheduleMetrics([run({ id: "a", ...plain, ...a }), run({ id: "b", ...plain, ...b })]).changeoverMinutes;

  it("uses the factory changeover rules", () => {
    expect(minutesFor({}, { toppings: ["cheese", "bacon"] })).toBe(10);
    expect(minutesFor({ toppings: ["cheese", "bacon"] }, {})).toBe(15);
    expect(minutesFor({ toppings: undefined }, {})).toBe(15);
    expect(minutesFor({}, { sauce: "white" })).toBe(15);
    expect(minutesFor({}, { dieType: "12in" })).toBe(20);
    expect(minutesFor({}, { sauce: "white", dieType: "12in" })).toBe(20);
    expect(minutesFor({ allergen: "egg" }, { dieType: "12in" })).toBe(60);
    expect(minutesFor({}, { brand: "Other" })).toBe(10);
  });

  it("adds toppings instead of clearing them out", () => {
    const res = optimizeSchedule([
      run({ id: "three", sauce: "red", toppings: ["cheese", "bacon", "ham"] }),
      run({ id: "two", sauce: "red", toppings: ["cheese", "bacon"] }),
      run({ id: "one", ...plain }),
    ]);
    expect(res.order).toEqual(["one", "two", "three"]);
    expect([res.before.changeoverMinutes, res.after.changeoverMinutes]).toEqual([30, 20]);
    expect(res.improved).toBe(true);
  });

  it("does not trade longer changeovers for tidier brand grouping", () => {
    const runs = [
      run({ id: "a1", brand: "A", sauce: "red", toppings: ["cheese"] }),
      run({ id: "b1", brand: "B", sauce: "red", toppings: ["cheese", "ham"] }),
      run({ id: "a2", brand: "A", sauce: "red", toppings: ["cheese", "ham", "bacon"] }),
      run({ id: "b2", brand: "B", sauce: "red", toppings: ["cheese", "ham", "bacon", "onion"] }),
    ];
    const res = optimizeSchedule(runs);
    expect(res.improved).toBe(false);
    expect(res.changed).toBe(false);
    expect(res.order).toEqual(["a1", "b1", "a2", "b2"]);
  });

  it("follows the factory's own minutes", () => {
    const runs = [
      run({ id: "1", ...plain, sauce: "red", dieType: "12in" }),
      run({ id: "2", ...plain, sauce: "white", dieType: "16in" }),
      run({ id: "3", ...plain, sauce: "red", dieType: "16in" }),
      run({ id: "4", ...plain, sauce: "white", dieType: "12in" }),
    ];
    const base = { fast: 10, average: 15, allergen: 60 };
    const switches = (ids: ScheduleRun[], key: "sauce" | "dieType") =>
      ids.filter((r, i) => i > 0 && r[key] !== ids[i - 1][key]).length;
    const sauceHeavy = optimizeSchedule(runs, [], { minutes: { ...base, sauce: 40, die: 1 } });
    const dieHeavy = optimizeSchedule(runs, [], { minutes: { ...base, sauce: 1, die: 40 } });
    expect(switches(sauceHeavy.ordered, "sauce")).toBe(1);
    expect(switches(dieHeavy.ordered, "dieType")).toBe(1);
  });

  it("counts the gap from the run already on the line", () => {
    const runs = [
      run({ id: "white", ...plain, sauce: "white" }),
      run({ id: "red", ...plain }),
    ];
    const precedingRun = run({ id: "live", ...plain });
    expect(optimizeSchedule(runs).improved).toBe(false);
    const res = optimizeSchedule(runs, [], { precedingRun });
    expect(res.order).toEqual(["red", "white"]);
    expect([res.before.changeoverMinutes, res.after.changeoverMinutes]).toEqual([30, 25]);
  });

  it("orders allergen groups to satisfy a sequence rule", () => {
    const rule: ProductionRule = {
      id: "r", name: "No soy after egg", type: "sequence", enforcement: "strict",
      enabled: true, attribute: "allergen", before: "egg", after: "soy",
    };
    for (const extra of [0, 12]) {
      const runs = [
        ...Array.from({ length: extra + 1 }, (_, i) => run({ id: `n${i}`, ...plain })),
        run({ id: "egg", ...plain, allergen: "egg" }),
        run({ id: "soy", ...plain, allergen: "soy" }),
      ];
      const res = optimizeSchedule(runs, [rule]);
      expect(res.before.ruleViolations).toBe(1);
      expect(res.after.ruleViolations).toBe(0);
      expect(res.order.slice(-2)).toEqual(["soy", "egg"]);
    }
  });

  it("never suggests a worse order and never drops a run", () => {
    let seed = 7;
    const pick = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let trial = 0; trial < 60; trial++) {
      const runs = Array.from({ length: 2 + pick(trial % 2 ? 9 : 30) }, (_, i) => run({
        id: String(i),
        brand: `B${pick(3)}`,
        sauce: ["red", "white"][pick(2)],
        dieType: ["12in", "16in"][pick(2)],
        allergen: ["none", "none", "egg", "soy"][pick(4)],
        toppings: ["cheese", "ham", "bacon"].filter(() => pick(2)),
      }));
      const { before, after, order, improved } = optimizeSchedule(runs);
      expect([...order].sort()).toEqual(runs.map((r) => r.id).sort());
      const fixed = before.allergenViolations - after.allergenViolations;
      expect(fixed).toBeGreaterThanOrEqual(0);
      if (improved && fixed === 0) expect(after.changeoverMinutes).toBeLessThanOrEqual(before.changeoverMinutes);
    }
  });

  it("matches a brute-force search on short days", () => {
    const permute = (list: ScheduleRun[]): ScheduleRun[][] => list.length < 2
      ? [list]
      : list.flatMap((r, i) => permute([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [r, ...rest]));
    const runs = [
      run({ id: "1", sauce: "red", dieType: "12in", toppings: ["cheese", "ham"] }),
      run({ id: "2", sauce: "white", dieType: "16in", toppings: ["cheese"] }),
      run({ id: "3", sauce: "red", dieType: "16in", toppings: ["cheese", "ham", "bacon"] }),
      run({ id: "4", sauce: "white", dieType: "12in", toppings: ["cheese", "onion"] }),
      run({ id: "5", sauce: "red", dieType: "12in", toppings: ["cheese"] }),
      run({ id: "6", sauce: "white", dieType: "16in", toppings: ["cheese", "onion", "ham"] }),
    ];
    const best = Math.min(...permute(runs).map((order) => scheduleMetrics(order).changeoverMinutes));
    expect(optimizeSchedule(runs).after.changeoverMinutes).toBe(best);
  });

  it("handles the largest allowed request", () => {
    const runs = Array.from({ length: 500 }, (_, i) => run({
      id: String(i), sauce: `s${i % 7}`, dieType: `d${i % 3}`,
      toppings: ["cheese", `t${i % 11}`], allergen: i % 5 === 0 ? "egg" : "none",
    }));
    const res = optimizeSchedule(runs);
    expect(new Set(res.order).size).toBe(500);
    expect(res.after.allergenViolations).toBe(0);
  });
});
