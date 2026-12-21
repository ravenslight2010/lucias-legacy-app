/** Prevent an open schedule editor from replacing a newer canonical run order. */
export function scheduleRunListChanged(
  openedRunIds: readonly string[],
  latestRuns: readonly { id: string }[] | null | undefined,
): boolean {
  if (!latestRuns) return openedRunIds.length > 0;
  return openedRunIds.length !== latestRuns.length
    || openedRunIds.some((id, index) => latestRuns[index]?.id !== id);
}

export interface ScheduleEditorRunBaseline {
  date: string;
  runs: readonly { id: string }[];
}

/** Fail closed unless the comparison baseline belongs to the selected date. */
export function scheduleRunListChangedForDate(
  baseline: ScheduleEditorRunBaseline | null | undefined,
  selectedDate: string,
  latestRuns: readonly { id: string }[] | null | undefined,
): boolean {
  if (!baseline || baseline.date !== selectedDate) return true;
  return scheduleRunListChanged(baseline.runs.map((run) => run.id), latestRuns);
}
