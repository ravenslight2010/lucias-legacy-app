import type { FormValues, HistoryDay, RunMeta } from "../types";
import type { BoardRun } from "./dayClocks";
import {
  changeoverBetween,
  MAX_CHANGEOVER_MIN,
  type ChangeoverMinutes,
} from "./changeover";

/** A suggestion needs at least this many clean samples. */
export const MIN_CHANGEOVER_SAMPLES = 5;
/** Gaps outside this window are treated as something other than a changeover. */
export const MIN_GAP_MIN = 1;
export const MAX_GAP_MIN = 180;

export type ChangeoverKind = "fast" | "average" | "sauce" | "die" | "allergen";

export interface ChangeoverSample {
  date: string;
  fromId: string;
  toId: string;
  /** Real minutes between the previous run ending and the next run starting. */
  minutes: number;
  /** What the rules planned for this gap, used to put it in one bucket. */
  kind: ChangeoverKind | "mixed";
}

const BASE_TYPE_KEYS = [
  "app1Type", "app2Type", "app3Type", "app4Type",
  "pep1Type", "pep1TypeB",
] as const;
const COMBINED_PEP_TYPE_KEYS = ["pep2Type", "pep2TypeB"] as const;
const APPLICATOR_RECIPE_KEYS = [
  ["app1Type", "app1CheeseRecipe"],
  ["app2Type", "app2CheeseRecipe"],
  ["app3Type", "app3CheeseRecipe"],
  ["app4Type", "app4CheeseRecipe"],
] as const;

/**
 * Lower-cased active toppings from a saved run, matching the server schedule
 * summary. Combined pepperoni and cleared applicators can retain hidden stale
 * values, so those fields must not affect the measured changeover.
 */
export function toppingsFromValues(values: Partial<FormValues> | undefined): string[] {
  const out = new Set<string>();
  const add = (name: unknown) => {
    const t = typeof name === "string" ? name.trim().toLowerCase() : "";
    if (t && t !== "none") out.add(t);
  };
  const v = (values ?? {}) as Record<string, unknown>;
  for (const key of BASE_TYPE_KEYS) add(v[key]);
  if (v.pep1Combined !== true) {
    for (const key of COMBINED_PEP_TYPE_KEYS) add(v[key]);
  }
  for (const [typeKey, recipeKey] of APPLICATOR_RECIPE_KEYS) {
    const type = typeof v[typeKey] === "string" ? v[typeKey].trim().toLowerCase() : "";
    if (!type || type === "none") continue;
    const rows = v[recipeKey];
    if (!Array.isArray(rows)) continue;
    for (const row of rows) {
      if (!row || typeof row !== "object" || Array.isArray(row)) continue;
      const r = row as { ingredient?: unknown; lbs?: unknown };
      const lbs = typeof r.lbs === "number"
        ? r.lbs
        : typeof r.lbs === "string" && r.lbs.trim() !== "" ? Number(r.lbs) : NaN;
      if (Number.isFinite(lbs) && lbs > 0) add(r.ingredient);
    }
  }
  return [...out].sort();
}

function boardRun(meta: RunMeta, values: Partial<FormValues> | undefined): BoardRun {
  const v = (values ?? {}) as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === "string" ? x : "");
  return {
    id: meta.id,
    brand: meta.brand,
    flavor: meta.flavor,
    casesNeeded: 0,
    dieType: str(v.dieType),
    allergen: str(v.allergen) || "none",
    mode: meta.subTab === "crusts" ? "crusts" : "dough",
    plan: {
      pizzasPerCase: 0, approxLineSpeed: 0, crustsPerCycle: 0, cycleSpeed: 0, freezerTime: 0,
      sauce: str(v.frontlineRecipeName).trim(),
      toppings: toppingsFromValues(values),
    },
  };
}

// Plan every gap with zeros for the extras so the reasons tell us which rule
// applied, independent of what the manager has currently saved.
const PROBE: ChangeoverMinutes = { fast: 1, average: 2, sauce: 0, die: 0, allergen: 3 };

function kindOf(prev: BoardRun, next: BoardRun): ChangeoverSample["kind"] {
  const { reasons } = changeoverBetween(prev, next, PROBE);
  if (reasons.includes("allergen deep clean")) return "allergen";
  const sauce = reasons.includes("sauce change");
  const die = reasons.includes("die change");
  if (sauce && die) return "mixed";
  if (sauce) return "sauce";
  if (die) return "die";
  return reasons.includes("toppings carried over") ? "fast" : "average";
}

/**
 * Real gaps between consecutive finished runs on the same day. A gap is left out
 * when the next run is marked as a break, when either run has no start and end
 * time, or when it is shorter than a minute or longer than three hours.
 */
export function collectChangeoverSamples(days: readonly HistoryDay[]): ChangeoverSample[] {
  const out: ChangeoverSample[] = [];
  for (const day of days) {
    const finished = day.runs
      .filter((r) => typeof r.startedAt === "number" && typeof r.endedAt === "number")
      .sort((a, b) => (a.startedAt as number) - (b.startedAt as number));
    for (let i = 1; i < finished.length; i++) {
      const prev = finished[i - 1];
      const next = finished[i];
      if (next.gapType === "break") continue;
      const minutes = ((next.startedAt as number) - (prev.endedAt as number)) / 60_000;
      if (!Number.isFinite(minutes) || minutes < MIN_GAP_MIN || minutes > MAX_GAP_MIN) continue;
      out.push({
        date: day.date,
        fromId: prev.id,
        toId: next.id,
        minutes,
        kind: kindOf(boardRun(prev, day.runValues?.[prev.id]), boardRun(next, day.runValues?.[next.id])),
      });
    }
  }
  return out;
}

export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface ChangeoverSuggestion {
  field: ChangeoverKind;
  /** Suggested whole minutes, or null when there are fewer than the minimum samples. */
  minutes: number | null;
  samples: number;
}

const clamp = (n: number) => Math.min(MAX_CHANGEOVER_MIN, Math.max(0, Math.round(n)));

/**
 * One suggestion per setting. Fast, average and allergen use the median of their
 * own gaps. Sauce and die extras use the median of how much longer those gaps ran
 * than the matching base (fast or average, measured when there are enough samples,
 * otherwise the saved value).
 */
export function suggestChangeoverMinutes(
  samples: readonly ChangeoverSample[],
  current: ChangeoverMinutes,
): ChangeoverSuggestion[] {
  const by = (kind: ChangeoverSample["kind"]) => samples.filter((s) => s.kind === kind).map((s) => s.minutes);
  const direct = (field: "fast" | "average" | "allergen"): ChangeoverSuggestion => {
    const list = by(field);
    return {
      field,
      samples: list.length,
      minutes: list.length >= MIN_CHANGEOVER_SAMPLES ? clamp(median(list) as number) : null,
    };
  };
  const fast = direct("fast");
  const average = direct("average");
  const allergen = direct("allergen");
  // The sauce and die gaps do not say whether toppings were cleared out, so they
  // are compared with the average base, which is the safer reading.
  const base = average.minutes ?? current.average;
  const extra = (field: "sauce" | "die"): ChangeoverSuggestion => {
    const list = by(field);
    return {
      field,
      samples: list.length,
      minutes: list.length >= MIN_CHANGEOVER_SAMPLES ? clamp((median(list) as number) - base) : null,
    };
  };
  return [fast, average, extra("sauce"), extra("die"), allergen];
}
