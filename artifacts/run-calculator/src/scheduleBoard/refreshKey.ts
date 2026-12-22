type ScheduleDayRevision = { date: string; revision?: number; runCount: number };
type LiveRunRevision = {
  id: string;
  brand?: unknown;
  flavor?: unknown;
  subTab?: unknown;
  startedAt?: unknown;
  endedAt?: unknown;
};

function field(values: object | undefined, key: string): unknown {
  return values && key in values
    ? (values as Record<string, unknown>)[key]
    : undefined;
}

function recipeSignature(value: unknown): unknown[][] {
  if (!Array.isArray(value)) return [];
  return value.map((row) => {
    const recipeRow = row && typeof row === "object" ? row as Record<string, unknown> : {};
    return [recipeRow.ingredient, recipeRow.lbs];
  });
}

/** Stable board reload key for canonical day, sauce, topping, and timing changes. */
export function buildScheduleBoardRefreshKey<TValues extends object>(input: {
  scheduleWriteAcknowledgementVersion: unknown;
  scheduledDays: readonly ScheduleDayRevision[];
  todayBreaks: unknown;
  todayRuns: readonly LiveRunRevision[];
  runValuesById: ReadonlyMap<string, TValues>;
}): string {
  const {
    scheduleWriteAcknowledgementVersion,
    scheduledDays,
    todayBreaks,
    todayRuns,
    runValuesById,
  } = input;
  return JSON.stringify({
    scheduleWriteAcknowledgementVersion,
    scheduled: scheduledDays.map((day) => [day.date, day.revision ?? 0, day.runCount]),
    todayBreaks,
    todayRuns: todayRuns.map((run) => {
      const values = runValuesById.get(run.id);
      return [
        run.id, run.brand, run.flavor, run.subTab, run.startedAt ?? null, run.endedAt ?? null,
        field(values, "casesNeeded"), field(values, "dieType"), field(values, "allergen"),
        field(values, "frontlineRecipeName"),
        field(values, "app1Type"), field(values, "app2Type"), field(values, "app3Type"), field(values, "app4Type"),
        field(values, "pep1Combined"), field(values, "pep1Type"), field(values, "pep1TypeB"),
        field(values, "pep2Type"), field(values, "pep2TypeB"),
        recipeSignature(field(values, "app1CheeseRecipe")),
        recipeSignature(field(values, "app2CheeseRecipe")),
        recipeSignature(field(values, "app3CheeseRecipe")),
        recipeSignature(field(values, "app4CheeseRecipe")),
        field(values, "pizzasPerCase"), field(values, "approxLineSpeed"),
        field(values, "crustsPerCycle"), field(values, "cycleSpeed"),
        field(values, "speedAdjustment"), field(values, "freezerTime"),
        field(values, "preTunnelMin"), field(values, "postTunnelMin"),
        field(values, "pressOvenMin"), field(values, "frontlineMin"),
        field(values, "tempCycleSpeed"), field(values, "tempCrustsPerCycle"),
        field(values, "tempFreezerTime"),
      ];
    }),
  });
}
