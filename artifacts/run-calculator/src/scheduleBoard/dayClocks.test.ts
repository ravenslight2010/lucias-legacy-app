import { describe, expect, it } from "vitest";
import {
  computeDayClocks,
  formatClock,
  parseClock,
  type BoardRun,
} from "./dayClocks";

const OPTS = { productionStartMin: 7 * 60, lineStopTargetMin: 19 * 60 + 15 };

function doughRun(id: string, cases: number, extra: Partial<BoardRun> = {}): BoardRun {
  return {
    id,
    brand: "Brand",
    flavor: id,
    casesNeeded: cases,
    dieType: "12in",
    allergen: "none",
    mode: "dough",
    plan: {
      pizzasPerCase: 12,
      approxLineSpeed: 0,
      crustsPerCycle: 4,
      cycleSpeed: 30,
      speedAdjustment: 1,
      freezerTime: 30,
    },
    ...extra,
  };
}

function crustRun(id: string, cases: number, extra: Partial<BoardRun> = {}): BoardRun {
  return {
    id,
    brand: "Brand",
    flavor: id,
    casesNeeded: cases,
    dieType: "",
    allergen: "none",
    mode: "crusts",
    plan: {
      pizzasPerCase: 12,
      approxLineSpeed: 120,
      crustsPerCycle: 0,
      cycleSpeed: 0,
      freezerTime: 20,
    },
    ...extra,
  };
}

describe("parseClock / formatClock", () => {
  it("round trips and rejects bad input", () => {
    expect(parseClock("19:15")).toBe(19 * 60 + 15);
    expect(parseClock("7:00")).toBe(420);
    expect(parseClock("24:00")).toBeNull();
    expect(parseClock("nope")).toBeNull();
    expect(parseClock(undefined)).toBeNull();
    expect(formatClock(19 * 60 + 15)).toBe("7:15 PM");
    expect(formatClock(0)).toBe("12:00 AM");
    expect(formatClock(null)).toBe("--:--");
  });
});

describe("computeDayClocks", () => {
  it("is empty with no runs", () => {
    const r = computeDayClocks([], undefined, OPTS);
    expect(r.status).toBe("empty");
    expect(r.lineStopMin).toBeNull();
  });

  it("dough day: line stop = start + production, line clear adds the last run's transit", () => {
    // 4 crusts/cycle x 30 cycles/min x speedAdjustment 1 = 120 pizzas/min.
    // 600 cases x 12 = 7200 pizzas = 60 min.
    const r = computeDayClocks([doughRun("a", 600)], undefined, OPTS);
    expect(r.productionMin).toBeCloseTo(60, 5);
    expect(r.lineStopMin).toBeCloseTo(7 * 60 + 60, 5);
    expect(r.drainMin).toBe(30);
    expect(r.lineClearMin).toBeCloseTo(8 * 60 + 30, 5);
    expect(r.status).toBe("green");
  });

  it("counts transit once (last run only), not once per run", () => {
    const r = computeDayClocks([doughRun("a", 600), doughRun("b", 600)], undefined, OPTS);
    expect(r.productionMin).toBeCloseTo(120, 5);
    // The two identical runs have the default 15 minute gap (toppings unknown).
    expect(r.changeoverMin).toBe(15);
    expect(r.lineStopMin).toBeCloseTo(7 * 60 + 120 + 15, 5);
    expect(r.lineClearMin).toBeCloseTo(7 * 60 + 120 + 15 + 30, 5);
  });

  it("crust day uses line speed and the crust run's own transit", () => {
    // 120 pizzas/min, 600 cases x 12 = 7200 = 60 min, transit 20.
    const r = computeDayClocks([crustRun("c", 600)], undefined, OPTS);
    expect(r.productionMin).toBeCloseTo(60, 5);
    expect(r.drainMin).toBe(20);
    expect(r.lineClearMin).toBeCloseTo(7 * 60 + 60 + 20, 5);
  });

  it("mixed day: drain follows whichever run is last", () => {
    const dough = doughRun("d", 600);
    const crust = crustRun("c", 600);
    expect(computeDayClocks([dough, crust], undefined, OPTS).drainMin).toBe(20);
    expect(computeDayClocks([crust, dough], undefined, OPTS).drainMin).toBe(30);
  });

  it("adds enabled breaks only", () => {
    const r = computeDayClocks(
      [doughRun("a", 600)],
      [
        { enabled: true, durationMin: 30 },
        { enabled: false, durationMin: 30 },
        { enabled: true, durationMin: 30 },
      ],
      OPTS,
    );
    expect(r.breakMin).toBe(60);
    expect(r.lineStopMin).toBeCloseTo(7 * 60 + 60 + 60, 5);
  });

  it("status thresholds: green on target, amber within 15 min, red beyond", () => {
    // Make line stop land exactly at target: 735 min of production at 120 ppm.
    const cases = (735 * 120) / 12;
    const onTarget = computeDayClocks([doughRun("a", cases)], undefined, OPTS);
    expect(onTarget.lineStopMin).toBeCloseTo(19 * 60 + 15, 5);
    expect(onTarget.status).toBe("green");

    const late10 = computeDayClocks([doughRun("a", cases + (10 * 120) / 12)], undefined, OPTS);
    expect(late10.status).toBe("amber");
    expect(late10.slackMin).toBeCloseTo(-10, 5);

    const late20 = computeDayClocks([doughRun("a", cases + (20 * 120) / 12)], undefined, OPTS);
    expect(late20.status).toBe("red");
  });

  it("leaves incomplete runs out of the totals and names them", () => {
    const broken = doughRun("x", 100, { plan: { ...doughRun("x", 1).plan!, pizzasPerCase: 0 } });
    const r = computeDayClocks([doughRun("a", 600), broken], undefined, OPTS);
    expect(r.includedRunIds).toEqual(["a"]);
    expect(r.missingRuns).toHaveLength(1);
    expect(r.missingRuns[0].id).toBe("x");
    expect(r.missingRuns[0].missing.join(" ")).toMatch(/pizzas per case/);
    // The last run is unknown, so line clear is not claimed.
    expect(r.lineClearMin).toBeNull();
  });

  it("a run with no setup is reported missing, not treated as zero", () => {
    const r = computeDayClocks([doughRun("a", 600, { plan: undefined })], undefined, OPTS);
    expect(r.status).toBe("empty");
    expect(r.missingRuns[0].missing).toEqual(["run setup"]);
  });

  it("reports allergen transitions in run order", () => {
    const r = computeDayClocks(
      [doughRun("a", 100, { allergen: "egg" }), doughRun("b", 100, { allergen: "none" })],
      undefined,
      OPTS,
    );
    expect(r.allergenWarnings).toHaveLength(1);
    expect(r.allergenWarnings[0].kind).toBe("clean-not-advisable");
    expect(r.allergenWarnings[0].fromId).toBe("a");
  });
});
