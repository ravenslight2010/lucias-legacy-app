// @vitest-environment node
import { expect, it } from "vitest";
import { caseIntervalsBetweenCanonicalArms } from "../../e2e/case-interval-evidence";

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
