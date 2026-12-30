/**
 * Server-computed values (live calc, projection, summary stats, run lines)
 * only describe what the server has been sent. After this device edits a run,
 * they stay rejected until the server accepts a payload built after the edit.
 *
 * A newer snapshot ID is not enough: server ticks and other devices advance the
 * snapshot while the edit is still waiting to be sent.
 */
export function createServerDerivedFence() {
  let editSequence = 0;
  const unsentEditByRunId = new Map<string, number>();
  const includedByPayload = new WeakMap<object, number>();

  const isStale = (runId: string): boolean => unsentEditByRunId.has(runId);

  return {
    markEdited(runId: string): void {
      unsentEditByRunId.set(runId, ++editSequence);
    },
    isStale,
    /** Call when a payload is built from the current local values. */
    payloadBuilt(payload: object): void {
      includedByPayload.set(payload, editSequence);
    },
    /** A rebased or rewritten copy carries no newer edits than its source. */
    payloadCopied(source: object, copy: object): void {
      const included = includedByPayload.get(source);
      if (included !== undefined) includedByPayload.set(copy, included);
    },
    /** The server accepted this payload, or holds nothing left to replay. */
    payloadAccepted(payload: object): void {
      const included = includedByPayload.get(payload);
      if (included === undefined) return;
      for (const [runId, sequence] of unsentEditByRunId) {
        if (sequence <= included) unsentEditByRunId.delete(runId);
      }
    },
    withoutStale<T>(byRunId: Record<string, T>): Record<string, T> {
      return Object.fromEntries(
        Object.entries(byRunId).filter(([runId]) => !isStale(runId)),
      );
    },
  };
}

/**
 * The server derives run lines from stored values only. Where this device
 * adjusts a run (carried-in freezer surplus), local math must win.
 */
export function withoutAdjustedRunLines<T>(
  serverLines: Record<string, T>,
  sources: ReadonlyArray<{ runId?: string | null; values: unknown }>,
  storedValuesByRunId: ReadonlyMap<string, unknown>,
): Record<string, T> {
  const lines = { ...serverLines };
  for (const { runId, values } of sources) {
    if (runId && storedValuesByRunId.has(runId) && values !== storedValuesByRunId.get(runId)) {
      delete lines[runId];
    }
  }
  return lines;
}
