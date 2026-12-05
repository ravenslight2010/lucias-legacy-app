import { expect, it } from "vitest";
import { doughContinuationEvidence, type AcceptedDoughClaim } from "../../e2e/dough-continuation-evidence";

const baseline = { runId: "run", generation: "run:1", revision: 25, counters: { traysOnLine: 10, batchesReady: 2 } };
const claims: AcceptedDoughClaim[] = [
  { revision: 26, claim: { runId: "run", generation: "run:1", channel: "tray-consume", mutations: [{ field: "traysOnLine", from: 10, to: 9 }] }, values: { traysOnLine: 9, batchesReady: 2 } },
  { revision: 27, claim: { runId: "run", generation: "run:1", channel: "batch-consume", mutations: [{ field: "batchesReady", from: 2, to: 1.75 }] }, values: { traysOnLine: 9, batchesReady: 1.75 } },
];

it("keeps an unmodified frame exact and applies only accepted later revisions", () => {
  expect(doughContinuationEvidence(baseline, [], 25)).toEqual(baseline.counters);
  expect(doughContinuationEvidence(baseline, claims, 26)).toEqual({ traysOnLine: 9, batchesReady: 2 });
  expect(doughContinuationEvidence(baseline, claims, 27)).toEqual({ traysOnLine: 9, batchesReady: 1.75 });
});
it("rejects a missing intermediate mutation or a duplicate accepted revision", () => {
  expect(doughContinuationEvidence(baseline, [claims[1]], 27)).toBeNull();
  expect(doughContinuationEvidence(baseline, [claims[0], claims[0]], 27)).toBeNull();
});
it("rejects a different generation, run, counter, direction or non-finite value", () => {
  for (const patch of [
    { generation: "other" }, { runId: "other" }, { channel: "case" },
    { mutations: [{ field: "batchesReady", from: 10, to: 9 }] },
    { mutations: [{ field: "traysOnLine", from: 10, to: 11 }] },
    { mutations: [{ field: "traysOnLine", from: 10, to: NaN }] },
  ]) {
    expect(doughContinuationEvidence(baseline, [{ ...claims[0], claim: { ...claims[0].claim, ...patch } }], 27)).toBeNull();
  }
});
it("requires the accepted response to acknowledge the whole expected counter pair", () => {
  expect(doughContinuationEvidence(baseline, [{ ...claims[0], values: { traysOnLine: 9, batchesReady: 3 } }], 27)).toBeNull();
  expect(doughContinuationEvidence(baseline, claims, 24)).toBeNull();
});
