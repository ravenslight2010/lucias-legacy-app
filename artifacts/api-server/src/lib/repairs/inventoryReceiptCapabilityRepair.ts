import { eq } from "drizzle-orm";
import { rolesTable } from "@workspace/db";
import type { RepairDefinition, RepairTransaction } from "../repairRegistry";

export const inventoryReceiptCapabilityRepairContract = Object.freeze({
  id: "inventory-receipt-capability-v1",
  targetRoles: ["warehouse", "qc-operator", "qc-manager"],
  addedCapability: "receive-inventory",
  behavior: "add-only-if-absent",
  preservesOtherCapabilities: true,
});

/**
 * Grants receipt access to the owner-approved starter roles on existing
 * installations without replacing any manager-edited capabilities.
 */
export const inventoryReceiptCapabilityRepair: RepairDefinition<RepairTransaction> = {
  id: inventoryReceiptCapabilityRepairContract.id,
  owner: "role-capability",
  dependencies: [],
  eligibility: "An approved Warehouse or QC starter role is missing receive-inventory.",
  mode: "automatic",
  executionMode: "runner-transactional",
  resultOwnership: "runner-marker",
  managerAllowed: false,
  safety: {
    affectedScope: "The capability lists of Warehouse, QC Operator, and QC Manager roles only.",
    excludedScope: "All other roles and all inventory, schedule, and run data.",
    rollback: "Remove only receive-inventory before any later authorized role edits.",
    evidence: "The data-heal marker records whether an approved role required the grant.",
  },
  async execute(tx) {
    let rolesUpdated = 0;
    for (const name of inventoryReceiptCapabilityRepairContract.targetRoles) {
      const [role] = await tx
        .select({ capabilities: rolesTable.capabilities })
        .from(rolesTable)
        .where(eq(rolesTable.name, name))
        .for("update");
      if (!role) throw new Error(`${name} role was not seeded before its receipt capability repair`);
      const capabilities = role.capabilities ?? [];
      if (capabilities.includes("receive-inventory")) continue;
      await tx
        .update(rolesTable)
        .set({ capabilities: [...capabilities, "receive-inventory"] })
        .where(eq(rolesTable.name, name));
      rolesUpdated += 1;
    }
    return { rolesUpdated };
  },
};
