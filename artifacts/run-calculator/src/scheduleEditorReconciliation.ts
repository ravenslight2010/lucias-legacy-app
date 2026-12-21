/** Prevent an open schedule editor from replacing a newer canonical run order. */
export function scheduleRunListChanged(
  openedRunIds: readonly string[],
  latestRuns: readonly { id: string }[] | null | undefined,
): boolean {
  if (!latestRuns) return openedRunIds.length > 0;
  return openedRunIds.length !== latestRuns.length
    || openedRunIds.some((id, index) => latestRuns[index]?.id !== id);
}
