import { describe, expect, it } from "vitest";
import { DEFAULT_VALUES } from "./types";
import { computeSummaryStats } from "./utils";
import { getWarehouseSauceNeed } from "./warehouseSauceNeed";

describe("warehouse bought-as-is sauce needs", () => {
  it("includes the calculated pound quantity without requiring recipe rows or batch size", () => {
    const values = {
      ...DEFAULT_VALUES,
      casesNeeded: 10,
      casesPerLayer: 1,
      pizzasPerCase: 1,
      frontlineRecipeName: "BBQ Sauce",
      frontlineRecipe: [],
      sauceOzPerPizza: 4,
      sauceBarrelLbs: 0,
    };
    const summary = computeSummaryStats(values);
    const need = getWarehouseSauceNeed({
      name: values.frontlineRecipeName,
      hasRecipeRows: false,
      usageConfigured: values.sauceOzPerPizza > 0,
      sauceLbs: summary.sauceLbs,
      sauceBatches: summary.sauceBatches,
    });

    expect(need).toEqual(expect.objectContaining({
      label: "BBQ Sauce",
      unit: "lbs",
    }));
    expect(need?.quantity).toBeCloseTo(32.75);
  });

  it("keeps mixed sauces in recipe expansion and omits unconfigured named sauces", () => {
    expect(getWarehouseSauceNeed({
      name: "House Red",
      hasRecipeRows: true,
      usageConfigured: true,
      sauceLbs: 33,
      sauceBatches: 0.33,
    })).toBeNull();
    expect(getWarehouseSauceNeed({
      name: "BBQ Sauce",
      hasRecipeRows: false,
      usageConfigured: true,
      sauceLbs: 0,
      sauceBatches: 0,
    })).toBeNull();
    expect(getWarehouseSauceNeed({
      name: "BBQ Sauce",
      hasRecipeRows: false,
      usageConfigured: false,
      sauceLbs: 30,
      sauceBatches: 0.3,
    })).toBeNull();
  });
});
