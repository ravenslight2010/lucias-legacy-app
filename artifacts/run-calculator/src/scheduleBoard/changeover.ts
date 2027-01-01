import {
  isValidChangeoverMinutes,
  MAX_CHANGEOVER_MIN as FACTORY_MAX_CHANGEOVER_MIN,
} from "@workspace/factory-constants";
import {
  changeoverGap,
  DEFAULT_CHANGEOVER_MINUTES,
  type ChangeoverMinutes,
  type ChangeoverReason,
} from "@workspace/production-rules";
import type { BoardRun } from "./dayClocks";

export { DEFAULT_CHANGEOVER_MINUTES, type ChangeoverMinutes, type ChangeoverReason };

const CHANGEOVER_FIELDS = ["fast", "average", "sauce", "die", "allergen"] as const;
export const MAX_CHANGEOVER_MIN = FACTORY_MAX_CHANGEOVER_MIN;

/** True when every field is a whole number of minutes from 0 to 240. */
export function isChangeoverMinutes(value: unknown): value is ChangeoverMinutes {
  return isValidChangeoverMinutes(value);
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

export interface Changeover {
  fromId: string;
  toId: string;
  minutes: number;
  reasons: ChangeoverReason[];
}

/** Gap between two board runs, using the shared changeover rules. */
export function changeoverBetween(
  prev: BoardRun,
  next: BoardRun,
  minutes: ChangeoverMinutes = DEFAULT_CHANGEOVER_MINUTES,
): Changeover {
  const shape = (run: BoardRun) => ({
    allergen: run.allergen,
    dieType: run.dieType,
    sauce: run.plan?.sauce,
    toppings: run.plan?.toppings,
  });
  return { fromId: prev.id, toId: next.id, ...changeoverGap(shape(prev), shape(next), minutes) };
}

export function changeoversForDay(
  runs: readonly BoardRun[],
  minutes: ChangeoverMinutes = DEFAULT_CHANGEOVER_MINUTES,
): Changeover[] {
  const out: Changeover[] = [];
  for (let i = 1; i < runs.length; i++) out.push(changeoverBetween(runs[i - 1], runs[i], minutes));
  return out;
}
