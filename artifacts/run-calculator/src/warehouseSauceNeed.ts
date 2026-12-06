export interface WarehouseSauceNeed {
  label: string;
  quantity: number;
  unit: "lbs" | "batches";
}

/**
 * A named sauce without component recipe rows is a bought-as-is ingredient.
 * Warehouse staff need its calculated pull in pounds, not a fabricated
 * batch count; retain the legacy batch fallback only when pounds are absent.
 */
export function getWarehouseSauceNeed(input: {
  name: string;
  hasRecipeRows: boolean;
  usageConfigured: boolean;
  sauceLbs: number;
  sauceBatches: number;
}): WarehouseSauceNeed | null {
  if (input.hasRecipeRows || !input.usageConfigured || !input.name.trim()) return null;
  if (Number.isFinite(input.sauceLbs) && input.sauceLbs > 0) {
    return { label: input.name.trim(), quantity: input.sauceLbs, unit: "lbs" };
  }
  if (Number.isFinite(input.sauceBatches) && input.sauceBatches > 0) {
    return { label: input.name.trim(), quantity: input.sauceBatches, unit: "batches" };
  }
  return null;
}
