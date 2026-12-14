import { eq } from "drizzle-orm";
import { rolesTable } from "@workspace/db";
import type { RepairDefinition, RepairTransaction } from "../repairRegistry";

export const inventoryRoleReceiptCapabilityRepairContract = Object.freeze({
  id: "inventory-role-receipt-capability-v1",
  targetRole: "inventory",
  addedCapability: "receive-inventory",
  behavior: "add-only-if-absent",
  preservesOtherCapabilities: true,
});

/**
 * Grants the owner-approved receipt access to the existing Inventory starter
 * role once, without replacing any other capabilities a manager already set.
 */
export const inventoryRoleReceiptCapabilityRepair: RepairDefinition<RepairTransaction> = {
  id: inventoryRoleReceiptCapabilityRepairContract.id,
  owner: "role-capability",
  dependencies: [],
  eligibility: "The existing inventory role does not yet include receive-inventory.",
  mode: "automatic",
  executionMode: "runner-transactional",
  resultOwnership: "runner-marker",
  managerAllowed: false,
  safety: {
    affectedScope: "The inventory role's capability list only.",
    excludedScope: "All other roles and all inventory, schedule, and run data.",
    rollback: "Remove only the receive-inventory grant before any later authorized role edits.",
    evidence: "The data-heal marker records whether the inventory role needed the approved grant.",
  },
  async execute(tx) {
    const [role] = await tx
      .select({ capabilities: rolesTable.capabilities })
      .from(rolesTable)
      .where(eq(rolesTable.name, "inventory"))
      .for("update");
    if (!role) throw new Error("inventory role was not seeded before its receipt capability repair");
    const capabilities = role.capabilities ?? [];
    if (capabilities.includes("receive-inventory")) return { rolesUpdated: 0 };
    await tx
      .update(rolesTable)
      .set({ capabilities: [...capabilities, "receive-inventory"] })
      .where(eq(rolesTable.name, "inventory"));
    return { rolesUpdated: 1 };
  },
};
