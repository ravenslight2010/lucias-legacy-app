/** Prevent an open schedule editor from replacing a newer canonical run order. */
export function scheduleRunListChanged(
  openedRunIds: readonly string[],
  latestRuns: readonly { id: string }[] | null | undefined,
): boolean {
  if (!latestRuns) return openedRunIds.length > 0;
  return openedRunIds.length !== latestRuns.length
    || openedRunIds.some((id, index) => latestRuns[index]?.id !== id);
}

export interface ScheduleEditorRunBaseline<T extends { id: string } = { id: string }> {
  date: string;
  runs: T[];
}

export async function loadScheduleEditorRunBaseline<T extends { id: string }>(
  date: string,
  today: string,
  liveRuns: readonly T[],
  fetchSchedulePayload: (date: string) => Promise<{
    available: boolean;
    payload: { dayState?: { runs?: readonly T[] } | null } | null;
  }>,
): Promise<ScheduleEditorRunBaseline<T> | null> {
  if (date === today) return { date, runs: liveRuns.map((run) => ({ ...run })) };
  const loaded = await fetchSchedulePayload(date);
  if (!loaded.available) return null;
  return {
    date,
    runs: loaded.payload?.dayState?.runs?.map((run) => ({ ...run })) ?? [],
  };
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
