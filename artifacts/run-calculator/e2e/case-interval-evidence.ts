/** Physical elapsed cases follow the canonical arm, not accepted-request count. */
export function caseIntervalsBetweenCanonicalArms(
  beforeDueAt: number, afterDueAt: number, periodMs: number,
): number {
  if (![beforeDueAt, afterDueAt, periodMs].every(Number.isFinite)
    || beforeDueAt <= 0 || afterDueAt < beforeDueAt || periodMs <= 0) {
    throw new Error("Canonical case interval evidence is missing or invalid");
  }
  const delta = afterDueAt - beforeDueAt;
  const intervals = Math.round(delta / periodMs);
  // Epoch-millisecond arithmetic can lose sub-millisecond precision. This
  // tolerance cannot add a case; non-whole cadence advances remain failures.
  if (Math.abs(delta - intervals * periodMs) > 1) {
    throw new Error("Canonical case arm did not advance by whole cadence intervals");
  }
  return intervals;
}
