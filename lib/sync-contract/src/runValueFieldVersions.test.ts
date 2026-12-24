import { describe, expect, it } from "vitest";
import { stampChangedRunValueFieldVersions } from "./runValueFieldVersions";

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
});
