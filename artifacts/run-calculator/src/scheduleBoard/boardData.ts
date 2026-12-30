import { getStoredResetEpoch } from "../adapters/browserResetPersistence";
import type { BoardBreak, BoardPlan, BoardRun } from "./dayClocks";

export interface BoardDay {
  date: string;
  revision: number;
  breaks: BoardBreak[];
  runs: BoardRun[];
}

function rec(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
const text = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const optNum = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined;

function normalizePlan(value: unknown): BoardPlan {
  const p = rec(value) ?? {};
  return {
    pizzasPerCase: num(p.pizzasPerCase),
    approxLineSpeed: num(p.approxLineSpeed),
    crustsPerCycle: num(p.crustsPerCycle),
    cycleSpeed: num(p.cycleSpeed),
    speedAdjustment: optNum(p.speedAdjustment),
    freezerTime: num(p.freezerTime),
    preTunnelMin: optNum(p.preTunnelMin),
    postTunnelMin: optNum(p.postTunnelMin),
    pressOvenMin: optNum(p.pressOvenMin),
    frontlineMin: optNum(p.frontlineMin),
    sauce: text(p.sauce).trim(),
    toppings: Array.isArray(p.toppings) ? p.toppings.filter((t): t is string => typeof t === "string") : [],
  };
}

/** Keeps an unexpected response (such as an auth error envelope) out of React state. */
export function normalizeBoardDays(value: unknown): BoardDay[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((rawDay): BoardDay[] => {
    const day = rec(rawDay);
    const date = text(day?.date);
    if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    const runs = Array.isArray(day.runs)
      ? day.runs.flatMap((rawRun): BoardRun[] => {
          const run = rec(rawRun);
          if (!run || !text(run.id)) return [];
          return [{
            id: text(run.id),
            brand: text(run.brand),
            flavor: text(run.flavor),
            casesNeeded: num(run.casesNeeded),
            dieType: text(run.dieType),
            allergen: text(run.allergen) || "none",
            mode: run.mode === "crusts" ? "crusts" : "dough",
            plan: run.plan ? normalizePlan(run.plan) : undefined,
            started: run.started === true,
          }];
        })
      : [];
    const breaks = Array.isArray(day.breaks)
      ? day.breaks.flatMap((rawBreak): BoardBreak[] => {
          const b = rec(rawBreak);
          return b ? [{ enabled: b.enabled === true, durationMin: num(b.durationMin) }] : [];
        })
      : [];
    return [{ date, revision: num(day.revision), breaks, runs }];
  });
}

function messageFrom(payload: unknown, fallback: string): string {
  const error = rec(payload)?.error;
  return typeof error === "string" && error.trim() ? error : fallback;
}

export async function fetchBoardWeek(
  today: string,
  from: string,
  to: string,
  fetcher: typeof fetch = fetch,
): Promise<BoardDay[]> {
  const qs = new URLSearchParams({ include: "runs", includeToday: "1", today, from, to });
  const response = await fetcher(`/api/sync/scheduled?${qs.toString()}`, { cache: "no-store" });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(messageFrom(payload, `Couldn't load the schedule (${response.status}).`));
  if (!Array.isArray(payload)) throw new Error("The schedule response was not valid. Try loading it again.");
  if (payload.some((day) => {
    const record = rec(day);
    return !record
      || !Array.isArray(record.runs)
      || typeof record.revision !== "number"
      || !Number.isSafeInteger(record.revision)
      || record.revision < 0;
  })) {
    throw new Error("The schedule response is missing run details. Reload the application and try again.");
  }
  return normalizeBoardDays(payload);
}

/** Persist a new run order for one FUTURE day. Resolves to an error message, or null on success. */
export async function postFutureReorder(
  day: Pick<BoardDay, "date" | "revision">,
  orderedRunIds: string[],
  senderId: string,
  fetcher: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const response = await fetcher("/api/sync/schedule-reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        date: day.date,
        orderedRunIds,
        expectedRevision: day.revision,
        resetEpoch: getStoredResetEpoch(),
        senderId,
      }),
    });
    if (response.ok) return null;
    const payload: unknown = await response.json().catch(() => null);
    const code = text(rec(payload)?.code);
    if (response.status >= 500) return "The reorder result is uncertain. Reload the week before trying again.";
    if (code === "SCHEDULE_REVISION_CONFLICT" || code === "SCHEDULE_RUN_SELECTION_CHANGED") {
      return "That day changed before the new order was saved. Nothing was changed; the board has been reloaded.";
    }
    return messageFrom(payload, "Couldn't reorder that day.");
  } catch {
    return "Couldn't confirm whether the reorder was saved. Reload the week before trying again.";
  }
}

/** Order after moving the run at `index` by `delta` (or the same order when out of range). */
export function orderAfterShift(runs: readonly { id: string }[], index: number, delta: -1 | 1): string[] {
  const ids = runs.map((r) => r.id);
  const target = index + delta;
  if (index < 0 || index >= ids.length || target < 0 || target >= ids.length) return ids;
  [ids[index], ids[target]] = [ids[target], ids[index]];
  return ids;
}
