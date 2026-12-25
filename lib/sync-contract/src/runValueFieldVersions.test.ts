import { describe, expect, it } from "vitest";
import {
  carryRunValueFieldVersions,
  stampChangedRunValueFieldVersions,
} from "./runValueFieldVersions";

describe("run-value field versions", () => {
  it("versions initial values and advances only changed fields", () => {
    const initial = stampChangedRunValueFieldVersions(
      {},
      { runValues: { run: { casesNeeded: 100, cycleSpeed: 30 } } },
    );
    expect(initial.runValueFieldVersions).toEqual({
      run: { casesNeeded: 1, cycleSpeed: 1 },
    });

    const changed = stampChangedRunValueFieldVersions(
      initial,
      {
        ...initial,
        runValues: { run: { casesNeeded: 100, cycleSpeed: 31 } },
      },
    );
    expect(changed.runValueFieldVersions).toEqual({
      run: { casesNeeded: 1, cycleSpeed: 2 },
    });
  });

  it("advances a field again when it returns to an earlier value", () => {
    const baseline = {
      runValues: { run: { approxLineSpeed: 30 } },
      runValueFieldVersions: { run: { approxLineSpeed: 4 } },
    };
    const changed = stampChangedRunValueFieldVersions(
      baseline,
      { ...baseline, runValues: { run: { approxLineSpeed: 40 } } },
    );
    const restored = stampChangedRunValueFieldVersions(
      changed,
      { ...changed, runValues: { run: { approxLineSpeed: 30 } } },
    );
    expect(restored.runValueFieldVersions).toEqual({
      run: { approxLineSpeed: 6 },
    });
  });

  it("versions removed fields and ignores client-supplied version maps", () => {
    const previous = {
      runValues: { run: { pressOvenMin: 4 } },
      runValueFieldVersions: { run: { pressOvenMin: 2 } },
    };
    const next = stampChangedRunValueFieldVersions(
      previous,
      {
        runValues: { run: {} },
        runValueFieldVersions: { run: { pressOvenMin: 9000, forged: 9000 } },
      },
    );
    expect(next.runValueFieldVersions).toEqual({
      run: { pressOvenMin: 3 },
    });
  });

  it("keeps the canonical version map present when there are no fields", () => {
    expect(stampChangedRunValueFieldVersions({}, { runValues: {} })).toEqual({
      runValues: {},
      runValueFieldVersions: {},
    });
  });

  it("carries moved run versions forward before stamping the destination", () => {
    const source = {
      runValues: { original: { casesNeeded: 100 } },
      runValueFieldVersions: { original: { casesNeeded: 8 } },
    };
    const destination = { runValues: {}, runValueFieldVersions: {} };
    const movedBase = carryRunValueFieldVersions(destination, source, [
      { from: "original", to: "moved" },
    ]);
    const moved = stampChangedRunValueFieldVersions(
      movedBase,
      { ...movedBase, runValues: { moved: { casesNeeded: 100 } } },
    );

    expect(moved.runValueFieldVersions).toEqual({
      moved: { casesNeeded: 9 },
    });
  });

  it("keeps the higher version when swapped runs share an identifier", () => {
    const left = {
      runValues: { shared: { casesNeeded: 100 } },
      runValueFieldVersions: { shared: { casesNeeded: 8 } },
    };
    const right = {
      runValues: { shared: { casesNeeded: 200 } },
      runValueFieldVersions: { shared: { casesNeeded: 11 } },
    };
    const sourceBase = carryRunValueFieldVersions(left, right, [
      { from: "shared", to: "shared" },
    ]);
    const swapped = stampChangedRunValueFieldVersions(
      sourceBase,
      { ...sourceBase, runValues: { shared: { casesNeeded: 200 } } },
    );

    expect(swapped.runValueFieldVersions).toEqual({
      shared: { casesNeeded: 12 },
    });
  });

  it("keeps untrusted run and field names as data without changing prototypes", () => {
    const next = JSON.parse(
      '{"runValues":{"__proto__":{"__proto__":1}}}',
    ) as Record<string, unknown>;
    const stamped = stampChangedRunValueFieldVersions({}, next);
    const versions = JSON.parse(
      JSON.stringify(stamped.runValueFieldVersions),
    ) as Record<string, Record<string, number>>;

    expect(Object.hasOwn(versions, "__proto__")).toBe(true);
    expect(Object.hasOwn(versions["__proto__"], "__proto__")).toBe(true);
    expect(versions["__proto__"]["__proto__"]).toBe(1);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
