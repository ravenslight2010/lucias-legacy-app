import { describe, expect, it } from "vitest";
import { resolveDieLineDefaults, resolveDieLineDefaultsOnSwitch } from "./dieDefaults";

// Adapted from v2/core/die-defaults.test.mjs. Zero is V1's untouched sentinel
// for some fields; it is NOT universally treated as a reviewed V2 zero.
const overrides = {
  custom: { crustsPerCycle: 6, cycleSpeed: 8, speedAdjustment: 0.92,
    freezerTime: 22, casesPerLayer: 6, preTunnelMin: 3.5, postTunnelMin: 3 },
  other: { crustsPerCycle: 5, cycleSpeed: 9, speedAdjustment: 0.95,
    freezerTime: 15, casesPerLayer: 4, preTunnelMin: 2, postTunnelMin: 2 },
};

describe("V2 die scenarios adapted to V1 field semantics", () => {
  it("fills missing manager defaults but preserves typed values without mutating the snapshot", () => {
    const current = { cycleSpeed: 7, preTunnelMin: 4 };
    const before = structuredClone({ current, overrides });
    expect(resolveDieLineDefaults("custom", current, overrides)).toMatchObject({
      crustsPerCycle: 6, freezerTime: 22, postTunnelMin: 3,
    });
    expect(resolveDieLineDefaults("custom", current, overrides)).not.toHaveProperty("cycleSpeed");
    expect(resolveDieLineDefaults("custom", current, overrides)).not.toHaveProperty("preTunnelMin");
    expect({ current, overrides }).toEqual(before);
  });

  it("replaces recognized auto-fills on explicit switching, not custom operator settings", () => {
    const current = { ...overrides.custom, cycleSpeed: 7, preTunnelMin: 4 };
    const patch = resolveDieLineDefaultsOnSwitch("other", current, overrides);
    expect(patch).toMatchObject({ crustsPerCycle: 5, freezerTime: 15, postTunnelMin: 2 });
    expect(patch).not.toHaveProperty("cycleSpeed");
    expect(patch).not.toHaveProperty("preTunnelMin");
  });

  it("does not invent an override for an unknown die or erase explicit station zeroes", () => {
    expect(resolveDieLineDefaults("unknown", {}, overrides)).toEqual({});
    expect(resolveDieLineDefaultsOnSwitch("unknown", overrides.custom, overrides)).toEqual({});
    const stationOverride = { ...overrides.custom, pressOvenMin: 5, frontlineMin: 2 };
    const patch = resolveDieLineDefaults("custom", { pressOvenMin: 0, frontlineMin: 0 }, { custom: stationOverride });
    expect(patch).not.toHaveProperty("pressOvenMin");
    expect(patch).not.toHaveProperty("frontlineMin");
  });
});
