---
name: Delayed form-write rebasing
description: Preserve canonical shared updates when a debounced browser form write lands later.
---

When a delayed form write lands after a newer durable update, rebase it against the latest durable state. The canonical value wins same-field conflicts, while unrelated local edits remain. Backfill row identity or metadata only when the local row itself is unchanged.

**Why:** A debounced local write can be queued before a shared update and arrive afterward; browser timing made this race visible in the cross-engine recovery tests.

**How to apply:** At the delayed write boundary, compare the original form snapshot, local edits, and current durable record. Resolve each field independently, preserve disjoint edits, and verify the result after reload in both sync peers.
