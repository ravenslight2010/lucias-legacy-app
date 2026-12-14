type Counters = { traysOnLine: number; batchesReady: number };
type Claim = {
  runId: string;
  generation: string;
  channel: string;
  mutations: Array<{ field: string; from: number; to: number }>;
};
export type AcceptedDoughClaim = {
  revision: number;
  claim: Claim;
  values: Counters;
};

/** Continue a captured server frame only through independently accepted mutations. */
export function doughContinuationEvidence(
  baseline: { runId: string; generation: string; revision: number; counters: Counters },
  claims: AcceptedDoughClaim[],
  throughRevision: number,
): Counters | null {
  const expected = { ...baseline.counters };
  if (!Number.isSafeInteger(baseline.revision) || !Number.isSafeInteger(throughRevision)
    || throughRevision < baseline.revision
    || !Object.values(expected).every((v) => Number.isFinite(v) && v >= 0)) return null;
  let previousRevision = baseline.revision;
  for (const { revision, claim, values } of claims
    .filter((entry) => entry.revision > baseline.revision && entry.revision <= throughRevision)
    .sort((a, b) => a.revision - b.revision)) {
    const field = claim.channel === "tray-produce" || claim.channel === "tray-consume"
      ? "traysOnLine" : claim.channel === "batch-produce" || claim.channel === "batch-consume"
        ? "batchesReady" : null;
    if (!field || !Number.isSafeInteger(revision) || revision <= previousRevision
      || claim.runId !== baseline.runId || claim.generation !== baseline.generation
      || claim.mutations.length !== 1) return null;
    const mutation = claim.mutations[0];
    const producing = claim.channel.endsWith("-produce");
    if (mutation.field !== field || mutation.from !== expected[field]
      || !Number.isFinite(mutation.to) || mutation.to < 0
      || (producing ? mutation.to <= mutation.from : mutation.to >= mutation.from)) return null;
    expected[field] = mutation.to;
    if (values.traysOnLine !== expected.traysOnLine || values.batchesReady !== expected.batchesReady) return null;
    previousRevision = revision;
  }
  return expected;
}
