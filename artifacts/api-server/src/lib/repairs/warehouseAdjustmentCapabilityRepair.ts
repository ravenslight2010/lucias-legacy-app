import { eq } from "drizzle-orm";
import { rolesTable } from "@workspace/db";
import type { RepairDefinition, RepairTransaction } from "../repairRegistry";

export const warehouseAdjustmentCapabilityRepairContract = Object.freeze({
  targetRole: "warehouse",
  addedCapability: "adjust-inventory",
  behavior: "add-only-if-absent",
  preservesOtherCapabilities: true,
});

/**
 * Adds the owner-approved stock-adjustment grant to existing Warehouse roles
 * once, preserving any manager-edited capabilities already on the role.
 */
export const warehouseAdjustmentCapabilityRepair: RepairDefinition<RepairTransaction> = {
  id: "warehouse-adjust-inventory-capability-v1",
  owner: "role-capability",
  dependencies: [],
  eligibility: "The existing warehouse role does not yet include adjust-inventory.",
  mode: "automatic",
  executionMode: "runner-transactional",
  resultOwnership: "runner-marker",
  managerAllowed: false,
  safety: {
    affectedScope: "The warehouse role's capability list only.",
    excludedScope: "All other roles and all inventory, schedule, and run data.",
    rollback: "Remove only the adjust-inventory grant before any later authorized role edits.",
    evidence: "The data-heal marker records whether the warehouse role needed the approved grant.",
  },
  async execute(tx) {
    const [role] = await tx
      .select({ capabilities: rolesTable.capabilities })
      .from(rolesTable)
      .where(eq(rolesTable.name, "warehouse"))
      .for("update");
    if (!role) throw new Error("warehouse role was not seeded before its capability repair");
    const capabilities = role.capabilities ?? [];
    if (capabilities.includes("adjust-inventory")) return { rolesUpdated: 0 };
    await tx
      .update(rolesTable)
      .set({ capabilities: [...capabilities, "adjust-inventory"] })
      .where(eq(rolesTable.name, "warehouse"));
    return { rolesUpdated: 1 };
  },
};
