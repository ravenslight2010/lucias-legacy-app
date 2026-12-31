---
name: Completed-history polling events
description: Keep completed-history event handling separate from network reconciliation.
---

Treat `COMPLETED_HISTORY_OUTBOX_EVENT` as a local state notification, not a request to reconcile again. Hydration dispatches the same event after successful reads, so refreshing from that listener can create an unbounded chain of network reads.

**Why:** an adaptive-polling attempt subscribed reconciliation to the hydration event and could repeatedly restart reads instead of backing off.

**How to apply:** keep event listeners limited to refreshing local pending/history state. Start network reconciliation from explicit online/focus events and the scheduled poll, and serialize overlapping reconciliations.
