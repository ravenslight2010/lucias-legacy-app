import { applyTemporaryOverrides } from "@workspace/live-calc";

// Read-only summary of one stored production day for GET /sync/scheduled.
// Pure: takes the stored JSON document and returns the fields the schedule
// board needs. It never mutates or validates the document beyond shape checks.

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function finite(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  return Number.isFinite(n) ? n : undefined;
}

function num(value: unknown): number {
  return finite(value) ?? 0;
}

export interface ScheduledRunPlan {
  pizzasPerCase: number;
  approxLineSpeed: number;
  crustsPerCycle: number;
  cycleSpeed: number;
  speedAdjustment?: number;
  freezerTime: number;
  preTunnelMin?: number;
  postTunnelMin?: number;
  pressOvenMin?: number;
  frontlineMin?: number;
}

export interface ScheduledRunSummary {
  id: string;
  brand: string;
  flavor: string;
  casesNeeded: number;
  dieType: string;
  allergen: string;
  mode: "dough" | "crusts";
  started: boolean;
  plan: ScheduledRunPlan;
}

export interface ScheduledBreakSummary {
  enabled: boolean;
  durationMin: number;
}

export interface ScheduledDaySummary {
  date: string;
  runCount: number;
  revision: number;
  breaks: ScheduledBreakSummary[];
  runs?: ScheduledRunSummary[];
}

function planFor(values: UnknownRecord): ScheduledRunPlan {
  const effective = applyTemporaryOverrides(values);
  const plan: ScheduledRunPlan = {
    pizzasPerCase: num(effective.pizzasPerCase),
    approxLineSpeed: num(effective.approxLineSpeed),
    crustsPerCycle: num(effective.crustsPerCycle),
    cycleSpeed: num(effective.cycleSpeed),
    freezerTime: num(effective.freezerTime),
  };
  const optional: Array<keyof Omit<ScheduledRunPlan, "pizzasPerCase" | "approxLineSpeed" | "crustsPerCycle" | "cycleSpeed" | "freezerTime">> = [
    "speedAdjustment", "preTunnelMin", "postTunnelMin", "pressOvenMin", "frontlineMin",
  ];
  for (const key of optional) {
    const value = finite(effective[key]);
    if (value !== undefined) plan[key] = value;
  }
  return plan;
}

export function summarizeScheduledDay(
  date: string,
  data: unknown,
  revision: number,
  includeRuns: boolean,
): ScheduledDaySummary {
  const doc = isRecord(data) ? data : {};
  const dayState = isRecord(doc.dayState) ? doc.dayState : {};
  const rawRuns = Array.isArray(dayState.runs) ? dayState.runs : [];
  const runValues = isRecord(doc.runValues) ? doc.runValues : {};
  const rawBreaks = Array.isArray(dayState.breaks) ? dayState.breaks : [];

  const summary: ScheduledDaySummary = {
    date,
    runCount: rawRuns.length,
    revision,
    breaks: rawBreaks.filter(isRecord).map((b) => ({
      enabled: b.enabled === true,
      durationMin: finite(b.durationMin) ?? 30,
    })),
  };

  if (includeRuns) {
    summary.runs = rawRuns.filter(isRecord).map((run) => {
      const id = text(run.id);
      const values = isRecord(runValues[id]) ? (runValues[id] as UnknownRecord) : {};
      return {
        id,
        brand: text(run.brand),
        flavor: text(run.flavor),
        casesNeeded: num(values.casesNeeded),
        dieType: text(values.dieType),
        allergen: text(values.allergen) || "none",
        mode: run.subTab === "crusts" ? "crusts" : "dough",
        started: run.startedAt != null || run.endedAt != null,
        plan: planFor(values),
      };
    });
  }
  return summary;
}
