import { allergenTransitionWarning, normalizeAllergen } from "@workspace/allergen";

// The one changeover calculation. The week board and the schedule-order
// suggestion both use it, so the two can never disagree about a gap.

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

export type ChangeoverReason =
  | "allergen deep clean"
  | "toppings cleared out"
  | "toppings carried over"
  | "sauce change"
  | "die change"
  | "toppings unknown";

/** What a run puts on the line, as far as a changeover is concerned. */
export interface ChangeoverRun {
  allergen: string;
  dieType?: string;
  sauce?: string;
  toppings?: readonly string[];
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
export function changeoverGap(
  prev: ChangeoverRun,
  next: ChangeoverRun,
  minutes: ChangeoverMinutes = DEFAULT_CHANGEOVER_MINUTES,
): { minutes: number; reasons: ChangeoverReason[] } {
  if (allergenTransitionWarning(normalizeAllergen(prev.allergen), normalizeAllergen(next.allergen))) {
    return { minutes: minutes.allergen, reasons: ["allergen deep clean"] };
  }

  const reasons: ChangeoverReason[] = [];
  const prevToppings = prev.toppings;
  const nextToppings = next.toppings;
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

  const sauceChanged = norm(prev.sauce) !== norm(next.sauce);
  const dieChanged = norm(prev.dieType) !== norm(next.dieType);
  let extra = 0;
  if (sauceChanged) { extra = Math.max(extra, minutes.sauce); reasons.push("sauce change"); }
  if (dieChanged) { extra = Math.max(extra, minutes.die); reasons.push("die change"); }
  return { minutes: total + extra, reasons };
}
