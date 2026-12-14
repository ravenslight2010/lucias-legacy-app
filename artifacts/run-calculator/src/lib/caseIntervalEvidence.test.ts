// @vitest-environment node
import { expect, it } from "vitest";
import { caseIntervalsBetweenCanonicalArms, caseMutationEvidence } from "../../e2e/case-interval-evidence";

it("distinguishes a client rollover from non-producing foreground timer re-arms", () => {
  const counters = [
    { field: "skidsCompleted", from: 0, to: 1 },
    { field: "casesOnCurrentSkid", from: 47, to: 0 },
  ];
  expect(caseIntervalsBetweenCanonicalArms(1_000_000, 1_018_000, 6_000)).toBe(3);
  expect(caseMutationEvidence(counters, 48)).toEqual({ fromTotal: 47, toTotal: 48, delta: 1 });
  expect(caseMutationEvidence([
    { field: "skidsCompleted", from: 1, to: 1 },
    { field: "casesOnCurrentSkid", from: 0, to: 2 },
  ], 48)).toEqual({ fromTotal: 48, toTotal: 50, delta: 2 });
});

it("rejects missing, duplicate, fractional, negative and invalid counter evidence", () => {
  const valid = [
    { field: "skidsCompleted", from: 0, to: 1 },
    { field: "casesOnCurrentSkid", from: 47, to: 0 },
  ];
  for (const invalid of [
    [], valid.slice(0, 1), [...valid, valid[0]],
    [valid[0], { ...valid[1], from: 48 }],
    [valid[0], { ...valid[1], to: 0.5 }],
    [{ ...valid[0], from: -1 }, valid[1]],
    [{ ...valid[0], to: Number.NaN }, valid[1]],
  ]) {
    expect(() => caseMutationEvidence(invalid, 48)).toThrow();
  }
  expect(() => caseMutationEvidence(valid, 0)).toThrow();
});

it("counts physical intervals independently of how many claims accepted them", () => {
  expect(caseIntervalsBetweenCanonicalArms(1_000_000, 1_000_000, 6_000)).toBe(0);
  expect(caseIntervalsBetweenCanonicalArms(1_000_000, 1_006_000, 6_000)).toBe(1);
  // One delayed accepted claim can consume both elapsed intervals.
  expect(caseIntervalsBetweenCanonicalArms(1_000_000, 1_012_000, 6_000)).toBe(2);
});

it("tolerates timestamp roundoff without accepting a partial or extra case", () => {
  expect(caseIntervalsBetweenCanonicalArms(1_000_000, 1_012_000.000244, 6_000)).toBe(2);
  expect(() => caseIntervalsBetweenCanonicalArms(1_000_000, 1_013_000, 6_000)).toThrow(/whole cadence/);
});

it("rejects missing clocks, regressing arms and invalid cadence", () => {
  for (const [before, after, period] of [
    [NaN, 1_006_000, 6_000], [1_000_000, Infinity, 6_000],
    [0, 6_000, 6_000], [1_000_000, 999_999, 6_000],
    [1_000_000, 1_006_000, 0], [1_000_000, 1_006_000, -1],
  ]) expect(() => caseIntervalsBetweenCanonicalArms(before, after, period)).toThrow();
});
