---
name: Warehouse role permissions
description: Owner-approved scope for Warehouse stock, count, and schedule actions.
---

The owner approved managers, Warehouse staff, QC Operators, and QC Managers to receive stock for existing inventory items. Other roles do not receive stock. Warehouse staff may also mark scheduled cycle-count sections as counted and adjust stock quantities. Count differences use stock adjustments rather than separate count records. Production schedules are view-only for Warehouse.

Do not treat permission to receive stock as approval to create or edit inventory catalog items; keep those manager-gated unless separately approved.

**Why:** The owner explicitly approved this role-to-action matrix, including the stock receipt roles, before Warehouse and QC permissions were expanded.

**How to apply:** Preserve these limits in both the UI and server authorization. Ask for approval before adding Warehouse access beyond this matrix.
