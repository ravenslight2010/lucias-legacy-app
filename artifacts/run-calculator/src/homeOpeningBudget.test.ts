import { describe, expect, it } from "vitest";
import {
  assertPhoneHomeOpeningBudget,
  PHONE_HOME_OPENING_BUDGET_MS,
} from "./homeOpeningBudget";

describe("phone Home opening budget", () => {
  it("allows an opening at or below the 10-second limit", () => {
    expect(() => assertPhoneHomeOpeningBudget(PHONE_HOME_OPENING_BUDGET_MS)).not.toThrow();
    expect(() => assertPhoneHomeOpeningBudget(9_999)).not.toThrow();
  });

  it("fails with the measured duration when an opening exceeds the limit", () => {
    expect(() => assertPhoneHomeOpeningBudget(10_000.5)).toThrow(
      "Home first view took 10000.5 ms; phone budget is 10000 ms.",
    );
  });
});
