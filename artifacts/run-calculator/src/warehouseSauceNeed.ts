export interface WarehouseSauceNeed {
  label: string;
  quantity: number;
  unit: "lbs" | "batches";
}

/**
 * A named sauce without component recipe rows is a bought-as-is ingredient.
 * When ounces per pizza are set, warehouse pulls the calculated pounds.
 * When they are not set, a batch count still appears on the pull list.
 */
export function getWarehouseSauceNeed(input: {
  name: string;
  hasRecipeRows: boolean;
  usageConfigured: boolean;
  sauceLbs: number;
  sauceBatches: number;
}): WarehouseSauceNeed | null {
  const label = input.name.trim();
  if (input.hasRecipeRows || !label) return null;
  if (input.usageConfigured && Number.isFinite(input.sauceLbs) && input.sauceLbs > 0) {
    return { label, quantity: input.sauceLbs, unit: "lbs" };
  }
  if (Number.isFinite(input.sauceBatches) && input.sauceBatches > 0) {
    return { label, quantity: input.sauceBatches, unit: "batches" };
  }
  return null;
}
