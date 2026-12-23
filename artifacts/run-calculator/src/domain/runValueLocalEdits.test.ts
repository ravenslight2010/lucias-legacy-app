import { describe, expect, it } from "vitest";
import { DEFAULT_VALUES } from "../types";
import {
  mergePendingRunValueEdits,
  reconcilePendingRunValueEdits,
} from "./runValueLocalEdits";

describe("pending run-value field edits", () => {
  it("preserves an offline field edit across an unrelated canonical update", () => {
    const baseline = { ...DEFAULT_VALUES, cycleSpeed: 30 };
    const local = { ...baseline, cycleSpeed: 31 };
    const pending = mergePendingRunValueEdits({}, baseline, local);
    const remote = {
      ...baseline,
      casesOnCurrentSkid: 7,
    };

    const rebased = reconcilePendingRunValueEdits(remote, pending);

    expect(rebased.values).toEqual({
      ...remote,
      cycleSpeed: 31,
    });
    expect(rebased.pending.cycleSpeed).toEqual({
      before: { present: true, value: 30 },
      after: { present: true, value: 31 },
    });
  });

  it("lets a newer canonical edit to the same field win", () => {
    const baseline = { ...DEFAULT_VALUES, cycleSpeed: 30 };
    const pending = mergePendingRunValueEdits(
      {},
      baseline,
      { ...baseline, cycleSpeed: 31 },
    );

    const rebased = reconcilePendingRunValueEdits(
      { ...baseline, cycleSpeed: 32 },
      pending,
    );

    expect(rebased.values.cycleSpeed).toBe(32);
    expect(rebased.pending).toEqual({});
  });

  it("clears a local edit once the canonical snapshot acknowledges it", () => {
    const baseline = { ...DEFAULT_VALUES, cycleSpeed: 30 };
    const pending = mergePendingRunValueEdits(
      {},
      baseline,
      { ...baseline, cycleSpeed: 31 },
    );

    const rebased = reconcilePendingRunValueEdits(
      { ...baseline, cycleSpeed: 31, casesOnCurrentSkid: 4 },
      pending,
    );

    expect(rebased.values.cycleSpeed).toBe(31);
    expect(rebased.values.casesOnCurrentSkid).toBe(4);
    expect(rebased.pending).toEqual({});
  });

  it("keeps the original baseline when the same field is edited repeatedly", () => {
    const baseline = { ...DEFAULT_VALUES, cycleSpeed: 30 };
    const first = mergePendingRunValueEdits(
      {},
      baseline,
      { ...baseline, cycleSpeed: 31 },
    );
    const second = mergePendingRunValueEdits(
      first,
      { ...baseline, cycleSpeed: 31 },
      { ...baseline, cycleSpeed: 32 },
    );

    expect(second.cycleSpeed).toEqual({
      before: { present: true, value: 30 },
      after: { present: true, value: 32 },
    });
    expect(
      mergePendingRunValueEdits(
        second,
        { ...baseline, cycleSpeed: 32 },
        baseline,
      ),
    ).toEqual({});
  });
});
