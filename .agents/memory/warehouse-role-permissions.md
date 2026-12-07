---
name: Warehouse role permissions
description: Owner-approved scope for Warehouse stock, count, and schedule actions.
---

The owner approved managers, Inventory staff, Warehouse staff, QC Operators, and QC Managers to receive stock for existing inventory items. Other roles do not receive stock. Warehouse staff may also mark scheduled cycle-count sections as counted and adjust stock quantities. Count differences use stock adjustments rather than separate count records. Production schedules are view-only for Warehouse.

On 2026-12-06 the owner decided the Inventory role can receive stock for existing items. That role keeps its existing catalog and adjustment access. The decision does not add Warehouse cycle-count powers, schedule editing, or any other new permission.

Do not treat permission to receive stock as approval to create or edit inventory catalog items; keep those manager-gated unless separately approved. The Inventory role already holds catalog access through manage-inventory; receiving does not widen that for Warehouse or QC.

**Why:** The owner explicitly approved this role-to-action matrix, including the stock receipt roles, before Warehouse and QC permissions were expanded. On 2026-12-06 the owner added the Inventory role to the receipt list.

**How to apply:** Preserve these limits in both the UI and server authorization. Ask for approval before adding Warehouse access beyond this matrix.
