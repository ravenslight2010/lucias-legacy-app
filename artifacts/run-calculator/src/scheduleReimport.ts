import type { FormValues, RunMeta } from "./types";

export type ScheduleReimportState = {
  keptRuns: RunMeta[];
  keptRunValues: Record<string, FormValues>;
  droppedRunIds: string[];
};

/**
 * Keep manual runs and imported runs that have started or ended when a
 * schedule is re-imported. Only untouched imported runs are replaced.
 */
export function reconcileScheduleReimport(
  existingRuns: readonly RunMeta[],
  existingRunValues: Readonly<Record<string, FormValues>>,
): ScheduleReimportState {
  const keptRuns = existingRuns.filter(
    (run) => !run.imported || Boolean(run.startedAt || run.endedAt),
  );
  const keptIds = new Set(keptRuns.map((run) => run.id));
  const keptRunValues: Record<string, FormValues> = {};
  for (const id of keptIds) {
    const values = existingRunValues[id];
    if (values) keptRunValues[id] = values;
  }
  const droppedRunIds = existingRuns
    .filter((run) => run.imported && !run.startedAt && !run.endedAt)
    .map((run) => run.id);

  return { keptRuns, keptRunValues, droppedRunIds };
}
