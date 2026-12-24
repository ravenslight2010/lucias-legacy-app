import { describe, expect, it } from "vitest";
import { DEFAULT_VALUES } from "../types";
import {
  applyAdvancedRunValueFieldsToLiveForm,
  mergePendingRunValueEdits,
  reconcilePendingRunValueEdits,
  reconcileVersionedRunValues,
} from "./runValueLocalEdits";

describe("pending run-value field edits", () => {
  it("preserves an offline field edit across an unrelated canonical update", () => {
    const baseline = { ...DEFAULT_VALUES, cycleSpeed: 30 };
    const local = { ...baseline, cycleSpeed: 31 };
    const pending = mergePendingRunValueEdits({}, baseline, local, { cycleSpeed: 4 });
    const remote = {
      ...baseline,
      casesOnCurrentSkid: 7,
    };

    const rebased = reconcilePendingRunValueEdits(remote, pending, { cycleSpeed: 4 });

    expect(rebased.values).toEqual({
      ...remote,
      cycleSpeed: 31,
    });
    expect(rebased.pending.cycleSpeed).toEqual({
      before: { present: true, value: 30 },
      after: { present: true, value: 31 },
      fieldVersion: 4,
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
      fieldVersion: 0,
    });
    expect(
      mergePendingRunValueEdits(
        second,
        { ...baseline, cycleSpeed: 32 },
        baseline,
      ),
    ).toEqual({});
  });

  it("rejects a pending same-field edit after the peer changed and restored that field", () => {
    const baseline = { ...DEFAULT_VALUES, approxLineSpeed: 30 };
    const local = { ...baseline, approxLineSpeed: 35 };
    const pending = mergePendingRunValueEdits(
      {},
      baseline,
      local,
      { approxLineSpeed: 4 },
    );

    const result = reconcileVersionedRunValues(
      { ...baseline, approxLineSpeed: 30 },
      local,
      pending,
      { approxLineSpeed: 4 },
      { approxLineSpeed: 6 },
    );

    expect(result.values.approxLineSpeed).toBe(30);
    expect(result.pending).toEqual({});
  });

  it("preserves an unrelated local field when only the remote field revision advanced", () => {
    const baseline = {
      ...DEFAULT_VALUES,
      approxLineSpeed: 30,
      casesNeeded: 100,
    };
    const local = { ...baseline, casesNeeded: 150 };
    const pending = mergePendingRunValueEdits(
      {},
      baseline,
      local,
      { casesNeeded: 2, approxLineSpeed: 3 },
    );
    const remote = { ...baseline, approxLineSpeed: 40 };

    const result = reconcileVersionedRunValues(
      remote,
      local,
      pending,
      { casesNeeded: 2, approxLineSpeed: 3 },
      { casesNeeded: 2, approxLineSpeed: 4 },
    );

    expect(result.values).toMatchObject({ approxLineSpeed: 40, casesNeeded: 150 });
    expect(result.pending.casesNeeded?.fieldVersion).toBe(2);
  });

  it("keeps a journal-only edit when stale recovery updates another field", () => {
    const stored = {
      ...DEFAULT_VALUES,
      approxLineSpeed: 30,
      casesNeeded: 100,
    };
    const journaled = { ...stored, casesNeeded: 150 };
    const localVersions = { approxLineSpeed: 3, casesNeeded: 2 };
    const pending = mergePendingRunValueEdits(
      {},
      stored,
      journaled,
      localVersions,
    );
    const remote = { ...stored, approxLineSpeed: 40 };

    const result = reconcileVersionedRunValues(
      remote,
      stored,
      pending,
      localVersions,
      { approxLineSpeed: 4, casesNeeded: 2 },
    );

    expect(result.values).toMatchObject({ approxLineSpeed: 40, casesNeeded: 150 });
    expect(result.pending.casesNeeded?.after).toEqual({
      present: true,
      value: 150,
    });
  });

  it("adopts untouched canonical fields without overwriting a newer live edit", () => {
    const live = {
      ...DEFAULT_VALUES,
      approxLineSpeed: 30,
      casesNeeded: 175,
    };
    const reconciled = {
      ...DEFAULT_VALUES,
      approxLineSpeed: 40,
      casesNeeded: 150,
    };

    const result = applyAdvancedRunValueFieldsToLiveForm(
      live,
      reconciled,
      { approxLineSpeed: 3, casesNeeded: 2 },
      { approxLineSpeed: 4, casesNeeded: 2 },
    );

    expect(result.values).toMatchObject({ approxLineSpeed: 40, casesNeeded: 175 });
    expect(result.updatedFields).toEqual(["approxLineSpeed"]);
  });
});
