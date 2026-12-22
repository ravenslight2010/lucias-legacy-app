import { describe, expect, it } from "vitest";
import type { HistoryDay, RunMeta } from "../types";
import { DEFAULT_CHANGEOVER_MINUTES } from "./changeover";
import {
  collectChangeoverSamples, median, suggestChangeoverMinutes, toppingsFromValues,
  MIN_CHANGEOVER_SAMPLES, type ChangeoverSample,
} from "./changeoverSamples";

const MIN = 60_000;
type V = Record<string, unknown>;

function day(date: string, specs: Array<{ id: string; start: number; end: number; values?: V; gapType?: "break" | "switchover" }>): HistoryDay {
  const runs = specs.map((s): RunMeta => ({
    id: s.id, brand: "B", flavor: s.id, startedAt: s.start * MIN, endedAt: s.end * MIN, gapType: s.gapType,
  } as RunMeta));
  const runValues: Record<string, V> = {};
  for (const s of specs) runValues[s.id] = s.values ?? {};
  return { date, runs, runValues } as unknown as HistoryDay;
}

describe("toppingsFromValues", () => {
  it("reads types and used cheese ingredients, ignoring none and zero pounds", () => {
    expect(toppingsFromValues({
      app1Type: "Sausage", app2Type: "none", pep1Type: " Pepperoni ",
      app1CheeseRecipe: [{ ingredient: "Mozzarella", lbs: 10 }, { ingredient: "Provolone", lbs: 0 }],
    } as never)).toEqual(["mozzarella", "pepperoni", "sausage"]);
  });

  it("ignores suppressed pepperoni fields when the first applicator is combined", () => {
    expect(toppingsFromValues({
      pep1Combined: true,
      pep1Type: "Pepperoni",
      pep1TypeB: "Italian Sausage",
      pep2Type: "Bacon",
      pep2TypeB: "Ham",
    } as never)).toEqual(["italian sausage", "pepperoni"]);
  });

  it("ignores stale cheese rows for cleared applicators", () => {
    expect(toppingsFromValues({
      app1Type: "none",
      app1CheeseRecipe: [{ ingredient: "Stale Mozzarella", lbs: 4 }],
      app2Type: "",
      app2CheeseRecipe: [{ ingredient: "Stale Provolone", lbs: 3 }],
      app3Type: "Cheese",
      app3CheeseRecipe: [{ ingredient: "Mozzarella", lbs: 5 }, { ingredient: "Zero", lbs: 0 }],
    } as never)).toEqual(["cheese", "mozzarella"]);
  });

  it("is empty for nothing", () => {
    expect(toppingsFromValues(undefined)).toEqual([]);
  });
});

describe("collectChangeoverSamples", () => {
  const same: V = { app1Type: "sausage", dieType: "12in", frontlineRecipeName: "Red", allergen: "none" };

  it("measures the gap from one run ending to the next starting", () => {
    const s = collectChangeoverSamples([day("2026-12-01", [
      { id: "a", start: 0, end: 60, values: same },
      { id: "b", start: 72, end: 130, values: same },
    ])]);
    expect(s).toHaveLength(1);
    expect(s[0].minutes).toBe(12);
    expect(s[0].kind).toBe("fast");
  });

  it("puts a gap in the bucket the rules would have planned", () => {
    const s = collectChangeoverSamples([day("2026-12-01", [
      { id: "a", start: 0, end: 60, values: same },
      { id: "b", start: 80, end: 120, values: { ...same, app1Type: "bacon" } },
      { id: "c", start: 140, end: 180, values: { ...same, app1Type: "bacon", frontlineRecipeName: "White" } },
      { id: "d", start: 200, end: 240, values: { ...same, app1Type: "bacon", frontlineRecipeName: "White", dieType: "14in" } },
      // none to an allergen is a standard switchover, not a deep clean.
      { id: "e", start: 300, end: 340, values: { ...same, app1Type: "bacon", frontlineRecipeName: "White", dieType: "14in", allergen: "milk" } },
      { id: "f", start: 360, end: 400, values: { ...same, app1Type: "bacon", frontlineRecipeName: "White", dieType: "14in", allergen: "wheat" } },
    ])]);
    expect(s.map((x) => x.kind)).toEqual(["average", "sauce", "die", "fast", "allergen"]);
  });

  it("skips breaks, unfinished runs, and gaps that are too short or too long", () => {
    const s = collectChangeoverSamples([day("2026-12-01", [
      { id: "a", start: 0, end: 60, values: same },
      { id: "b", start: 90, end: 120, values: same, gapType: "break" },
      { id: "c", start: 120.5, end: 150, values: same },
      { id: "d", start: 400, end: 430, values: same },
    ])]);
    expect(s).toHaveLength(0);
  });

  it("orders runs by start time, not list order", () => {
    const s = collectChangeoverSamples([day("2026-12-01", [
      { id: "b", start: 75, end: 130, values: same },
      { id: "a", start: 0, end: 60, values: same },
    ])]);
    expect(s).toHaveLength(1);
    expect(s[0].fromId).toBe("a");
    expect(s[0].minutes).toBe(15);
  });

  it("never pairs runs from different days", () => {
    const one = day("2026-12-01", [{ id: "a", start: 0, end: 60, values: same }]);
    const two = day("2026-12-02", [{ id: "b", start: 70, end: 130, values: same }]);
    expect(collectChangeoverSamples([one, two])).toHaveLength(0);
  });
});

describe("median", () => {
  it("handles odd, even and empty lists", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(median([])).toBeNull();
  });
});

describe("suggestChangeoverMinutes", () => {
  const mk = (kind: ChangeoverSample["kind"], minutes: number[]): ChangeoverSample[] =>
    minutes.map((m, i) => ({ date: "d", fromId: `a${i}`, toId: `b${i}`, minutes: m, kind }));
  const by = (list: ReturnType<typeof suggestChangeoverMinutes>, field: string) => list.find((x) => x.field === field)!;

  it("waits for the minimum number of samples", () => {
    const list = suggestChangeoverMinutes(mk("fast", [9, 10, 11, 12]), DEFAULT_CHANGEOVER_MINUTES);
    expect(MIN_CHANGEOVER_SAMPLES).toBe(5);
    expect(by(list, "fast")).toMatchObject({ minutes: null, samples: 4 });
  });

  it("uses the median so one odd gap does not move it", () => {
    const list = suggestChangeoverMinutes(mk("fast", [9, 10, 11, 12, 90]), DEFAULT_CHANGEOVER_MINUTES);
    expect(by(list, "fast").minutes).toBe(11);
  });

  it("measures sauce and die as time beyond the average base", () => {
    const samples = [...mk("average", [14, 15, 16, 15, 15]), ...mk("sauce", [20, 20, 21, 19, 20]), ...mk("die", [25, 26, 24, 25, 30])];
    const list = suggestChangeoverMinutes(samples, DEFAULT_CHANGEOVER_MINUTES);
    expect(by(list, "average").minutes).toBe(15);
    expect(by(list, "sauce").minutes).toBe(5);
    expect(by(list, "die").minutes).toBe(10);
  });

  it("falls back to the saved average when it has not been measured", () => {
    const list = suggestChangeoverMinutes(mk("sauce", [20, 20, 20, 20, 20]), { ...DEFAULT_CHANGEOVER_MINUTES, average: 12 });
    expect(by(list, "sauce").minutes).toBe(8);
  });

  it("never suggests a negative extra and caps at 240", () => {
    const low = suggestChangeoverMinutes(mk("sauce", [5, 5, 5, 5, 5]), DEFAULT_CHANGEOVER_MINUTES);
    expect(by(low, "sauce").minutes).toBe(0);
    const high = suggestChangeoverMinutes(mk("allergen", [300, 300, 300, 300, 300]), DEFAULT_CHANGEOVER_MINUTES);
    expect(by(high, "allergen").minutes).toBe(240);
  });

  it("leaves mixed sauce-and-die gaps out of every bucket", () => {
    const list = suggestChangeoverMinutes(mk("mixed", [40, 40, 40, 40, 40]), DEFAULT_CHANGEOVER_MINUTES);
    expect(list.every((x) => x.minutes === null)).toBe(true);
  });
});
