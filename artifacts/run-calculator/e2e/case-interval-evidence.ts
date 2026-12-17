/** Server catch-up intervals; client foreground re-arms are not production. */
export function caseIntervalsBetweenCanonicalArms(
  beforeDueAt: number, afterDueAt: number, periodMs: number,
): number {
  if (![beforeDueAt, afterDueAt, periodMs].every(Number.isFinite)
    || beforeDueAt <= 0 || afterDueAt < beforeDueAt || periodMs <= 0) {
    throw new Error("Canonical case interval evidence is missing or invalid");
  }
  const delta = afterDueAt - beforeDueAt;
  const intervals = Math.round(delta / periodMs);
  const residualMs = delta - intervals * periodMs;
  // Epoch-millisecond arithmetic can lose sub-millisecond precision. This
  // tolerance cannot add a case; non-whole cadence advances remain failures.
  if (Math.abs(residualMs) > 1) {
    throw new Error(
      `Canonical case arm did not advance by whole cadence intervals ` +
      `(deltaMs=${delta}, periodMs=${periodMs}, nearestIntervals=${intervals}, residualMs=${residualMs})`,
    );
  }
  return intervals;
}

/** Read only the two coupled case counters; reject incomplete receipt evidence. */
export function caseMutationEvidence(
  mutations: ReadonlyArray<{ field?: unknown; from?: unknown; to?: unknown }>,
  casesPerSkid: number,
): { fromTotal: number; toTotal: number; delta: number } {
  const skids = mutations.filter((mutation) => mutation.field === "skidsCompleted");
  const cases = mutations.filter((mutation) => mutation.field === "casesOnCurrentSkid");
  if (!Number.isSafeInteger(casesPerSkid) || casesPerSkid <= 0
    || skids.length !== 1 || cases.length !== 1) {
    throw new Error("Coupled case mutation evidence is missing or ambiguous");
  }
  const total = (edge: "from" | "to") => {
    const skidCount = skids[0][edge];
    const caseCount = cases[0][edge];
    if (typeof skidCount !== "number" || typeof caseCount !== "number"
      || !Number.isSafeInteger(skidCount) || skidCount < 0
      || !Number.isSafeInteger(caseCount) || caseCount < 0 || caseCount >= casesPerSkid
      || !Number.isSafeInteger(skidCount * casesPerSkid + caseCount)) {
      throw new Error("Coupled case mutation values are invalid");
    }
    return skidCount * casesPerSkid + caseCount;
  };
  const fromTotal = total("from");
  const toTotal = total("to");
  return { fromTotal, toTotal, delta: toTotal - fromTotal };
}
