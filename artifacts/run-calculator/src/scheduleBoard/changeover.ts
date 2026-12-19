import { allergenTransitionWarning, normalizeAllergen } from "@workspace/allergen";
import type { BoardRun } from "./dayClocks";

/** Minutes of line time between one run ending and the next beginning. */
export interface ChangeoverMinutes {
  /** Nothing from the previous run's toppings has to be cleared out. */
  fast: number;
  /** Something from the previous run's toppings has to be cleared out (or unknown). */
  average: number;
  /** Extra when the sauce changes. */
  sauce: number;
  /** Extra when the die changes (up to this much). */
  die: number;
  /** Allergen to a different allergen, or allergen to non-allergen: deep clean and tests. */
  allergen: number;
}

export const DEFAULT_CHANGEOVER_MINUTES: ChangeoverMinutes = {
  fast: 10,
  average: 15,
  sauce: 5,
  die: 10,
  allergen: 60,
};

const CHANGEOVER_FIELDS = ["fast", "average", "sauce", "die", "allergen"] as const;
export const MAX_CHANGEOVER_MIN = 240;

/** True when every field is a whole number of minutes from 0 to 240. */
export function isChangeoverMinutes(value: unknown): value is ChangeoverMinutes {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return CHANGEOVER_FIELDS.every((k) => typeof v[k] === "number" && Number.isInteger(v[k]) && (v[k] as number) >= 0 && (v[k] as number) <= MAX_CHANGEOVER_MIN);
}

/** A saved setting merged over the defaults, or null when nothing usable is saved. */
export function normalizeChangeoverMinutes(value: unknown): ChangeoverMinutes | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const out = { ...DEFAULT_CHANGEOVER_MINUTES };
  for (const k of CHANGEOVER_FIELDS) {
    const n = v[k];
    if (typeof n === "number" && Number.isFinite(n)) out[k] = Math.min(MAX_CHANGEOVER_MIN, Math.max(0, Math.round(n)));
  }
  return out;
}

export type ChangeoverReason =
  | "allergen deep clean"
  | "toppings cleared out"
  | "toppings carried over"
  | "sauce change"
  | "die change"
  | "toppings unknown";

export interface Changeover {
  fromId: string;
  toId: string;
  minutes: number;
  reasons: ChangeoverReason[];
}

const norm = (s: string | undefined): string => (s ?? "").trim().toLowerCase();

/**
 * Gap between two consecutive runs.
 *
 * - Allergen deep clean (allergen to a different allergen, or allergen to none)
 *   replaces everything else, because the clean and tests cover it.
 * - Otherwise the base is fast when every topping on the previous run is also
 *   used by the next one (adding toppings is quick, clearing them out is not),
 *   and average when something must be cleared out or toppings are unknown.
 * - A sauce or die change adds an extra; when both happen the longer one covers both.
 */
export function changeoverBetween(
  prev: BoardRun,
  next: BoardRun,
  minutes: ChangeoverMinutes = DEFAULT_CHANGEOVER_MINUTES,
): Changeover {
  const base = { fromId: prev.id, toId: next.id };
  if (allergenTransitionWarning(normalizeAllergen(prev.allergen), normalizeAllergen(next.allergen))) {
    return { ...base, minutes: minutes.allergen, reasons: ["allergen deep clean"] };
  }

  const reasons: ChangeoverReason[] = [];
  const prevToppings = prev.plan?.toppings;
  const nextToppings = next.plan?.toppings;
  let total: number;
  if (!prevToppings || !nextToppings || prevToppings.length === 0 || nextToppings.length === 0) {
    total = minutes.average;
    reasons.push("toppings unknown");
  } else {
    const nextSet = new Set(nextToppings);
    const clearsOut = prevToppings.some((t) => !nextSet.has(t));
    total = clearsOut ? minutes.average : minutes.fast;
    reasons.push(clearsOut ? "toppings cleared out" : "toppings carried over");
  }

  const sauceChanged = norm(prev.plan?.sauce) !== norm(next.plan?.sauce);
  const dieChanged = norm(prev.dieType) !== norm(next.dieType);
  let extra = 0;
  if (sauceChanged) { extra = Math.max(extra, minutes.sauce); reasons.push("sauce change"); }
  if (dieChanged) { extra = Math.max(extra, minutes.die); reasons.push("die change"); }
  return { ...base, minutes: total + extra, reasons };
}

export function changeoversForDay(
  runs: readonly BoardRun[],
  minutes: ChangeoverMinutes = DEFAULT_CHANGEOVER_MINUTES,
): Changeover[] {
  const out: Changeover[] = [];
  for (let i = 1; i < runs.length; i++) out.push(changeoverBetween(runs[i - 1], runs[i], minutes));
  return out;
}
