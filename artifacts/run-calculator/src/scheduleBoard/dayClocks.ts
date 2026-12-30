import { estimateRun, resolveLineTiming } from "@workspace/live-calc";
import { changeoversForDay, DEFAULT_CHANGEOVER_MINUTES, type Changeover, type ChangeoverMinutes } from "./changeover";
import { allergenSequenceWarnings, normalizeAllergen, type AllergenSequenceWarning } from "@workspace/allergen";

/** Per-run planning values the server returns for the board (a subset of the run's saved setup). */
export interface BoardPlan {
  pizzasPerCase: number;
  approxLineSpeed: number;
  crustsPerCycle: number;
  cycleSpeed: number;
  speedAdjustment?: number;
  /** Total line transit in minutes (press/oven or frontline through packaging). */
  freezerTime: number;
  preTunnelMin?: number;
  postTunnelMin?: number;
  pressOvenMin?: number;
  frontlineMin?: number;
  sauce?: string;
  toppings?: string[];
}

export interface BoardRun {
  id: string;
  brand: string;
  flavor: string;
  casesNeeded: number;
  dieType: string;
  allergen: string;
  /** "crusts" = premade crust run: skips press/oven and starts at frontline. */
  mode: "dough" | "crusts";
  plan?: BoardPlan;
  started?: boolean;
}

export interface BoardBreak {
  enabled: boolean;
  durationMin: number;
}

export type DayStatus = "empty" | "green" | "amber" | "red";

export interface MissingRun {
  id: string;
  label: string;
  missing: string[];
}

export interface DayClocks {
  /** Minutes after midnight when the line stops (last run finishes). Null when nothing could be estimated. */
  lineStopMin: number | null;
  /** Minutes after midnight when the last run has drained and packaging is clear. Informational only. */
  lineClearMin: number | null;
  /** Target minus line stop. Positive = ahead of target, negative = late. */
  slackMin: number | null;
  status: DayStatus;
  productionMin: number;
  breakMin: number;
  /** Gaps between consecutive runs (all consecutive pairs, in run order). */
  changeovers: Changeover[];
  changeoverMin: number;
  drainMin: number | null;
  includedRunIds: string[];
  missingRuns: MissingRun[];
  allergenWarnings: AllergenSequenceWarning[];
}

export interface DayClockOptions {
  productionStartMin: number;
  lineStopTargetMin: number;
  /** Minutes past the target that still counts as amber. */
  amberWindowMin?: number;
  /** Changeover minutes; defaults to DEFAULT_CHANGEOVER_MINUTES. */
  changeover?: ChangeoverMinutes;
}

export const DEFAULT_PRODUCTION_START_MIN = 7 * 60;
export const DEFAULT_LINE_STOP_TARGET_MIN = 19 * 60 + 15;
export const DEFAULT_AMBER_WINDOW_MIN = 15;

export function runLabel(run: Pick<BoardRun, "brand" | "flavor">): string {
  return [run.brand, run.flavor].filter(Boolean).join(" ") || "Unnamed run";
}

/** "HH:MM" to minutes after midnight, or null when malformed. */
export function parseClock(value: string | null | undefined): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

export function formatClock(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes)) return "--:--";
  const total = Math.round(minutes);
  const h = Math.floor(total / 60) % 24;
  const m = ((total % 60) + 60) % 60;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")} ${suffix}`;
}

interface RunTiming {
  productionMin: number;
  drainMin: number;
}

function timingFor(run: BoardRun): { timing: RunTiming | null; missing: string[] } {
  const plan = run.plan;
  if (!plan) return { timing: null, missing: ["run setup"] };
  const est = estimateRun(
    {
      casesNeeded: run.casesNeeded,
      pizzasPerCase: plan.pizzasPerCase,
      approxLineSpeed: plan.approxLineSpeed,
      crustsPerCycle: plan.crustsPerCycle,
      cycleSpeed: plan.cycleSpeed,
      speedAdjustment: plan.speedAdjustment,
      freezerTime: plan.freezerTime,
    },
    { subTab: run.mode },
  );
  if (est.missing.length > 0 || est.durationSec === undefined || est.freezerMin === undefined) {
    return { timing: null, missing: est.missing.length ? est.missing : ["run duration"] };
  }
  // estimateRun's duration includes the line transit once; the board counts
  // transit only for the last run (drain), so remove it from production time.
  const productionMin = Math.max(0, est.durationSec / 60 - est.freezerMin);
  const resolved = resolveLineTiming({
    freezerTime: plan.freezerTime,
    preTunnelMin: plan.preTunnelMin,
    postTunnelMin: plan.postTunnelMin,
    pressOvenMin: plan.pressOvenMin,
    frontlineMin: plan.frontlineMin,
    isCrust: run.mode === "crusts",
  });
  return { timing: { productionMin, drainMin: resolved.totalMin }, missing: [] };
}

/**
 * The two clocks for one planned day.
 *
 * Line stop = production start + sum of each run's production time + enabled
 * breaks + the changeover gaps between consecutive runs. Line clear = line stop + the last run's full line transit. Only the
 * line stop is compared with the target; line clear is informational because
 * packaging is done once the line timer clears.
 */
export function computeDayClocks(
  runs: readonly BoardRun[],
  breaks: readonly BoardBreak[] | undefined,
  options: DayClockOptions,
): DayClocks {
  const amber = options.amberWindowMin ?? DEFAULT_AMBER_WINDOW_MIN;
  const missingRuns: MissingRun[] = [];
  const included: Array<{ run: BoardRun; timing: RunTiming }> = [];
  let lastRunTimingKnown = true;

  runs.forEach((run, index) => {
    const { timing, missing } = timingFor(run);
    if (timing) included.push({ run, timing });
    else {
      missingRuns.push({ id: run.id, label: runLabel(run), missing });
      if (index === runs.length - 1) lastRunTimingKnown = false;
    }
  });

  const allergenWarnings = allergenSequenceWarnings(
    runs.map((run, i) => ({
      id: run.id,
      label: `Run ${i + 1} · ${runLabel(run)}`,
      allergen: normalizeAllergen(run.allergen),
    })),
  );

  const breakMin = (breaks ?? []).reduce(
    (sum, b) => sum + (b.enabled && Number.isFinite(b.durationMin) ? b.durationMin : 0),
    0,
  );

  const changeovers = changeoversForDay(runs, options.changeover ?? DEFAULT_CHANGEOVER_MINUTES);
  const changeoverMin = changeovers.reduce((sum, c) => sum + c.minutes, 0);

  if (included.length === 0) {
    return {
      lineStopMin: null,
      lineClearMin: null,
      slackMin: null,
      status: "empty",
      productionMin: 0,
      breakMin,
      changeovers,
      changeoverMin,
      drainMin: null,
      includedRunIds: [],
      missingRuns,
      allergenWarnings,
    };
  }

  const productionMin = included.reduce((sum, item) => sum + item.timing.productionMin, 0);
  const lineStopMin = options.productionStartMin + productionMin + breakMin + changeoverMin;
  const drainMin = lastRunTimingKnown ? included[included.length - 1].timing.drainMin : null;
  const lineClearMin = drainMin === null ? null : lineStopMin + drainMin;
  const slackMin = options.lineStopTargetMin - lineStopMin;
  const status: DayStatus = slackMin >= 0 ? "green" : slackMin >= -amber ? "amber" : "red";

  return {
    lineStopMin,
    lineClearMin,
    slackMin,
    status,
    productionMin,
    breakMin,
    changeovers,
    changeoverMin,
    drainMin,
    includedRunIds: included.map((item) => item.run.id),
    missingRuns,
    allergenWarnings,
  };
}
