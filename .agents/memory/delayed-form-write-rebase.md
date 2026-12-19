---
name: Delayed form-write rebasing
description: Preserve canonical shared updates when a debounced browser form write lands later.
---

When a delayed form write lands after a newer durable update, rebase it against the latest durable state. The canonical value wins same-field conflicts, while unrelated local edits remain. If the write also updates a shared profile, rebase that profile candidate against the latest profile too; a stale run copy must not fan out over a newer profile. Backfill row identity or metadata only when the local row itself is unchanged.

**Why:** A debounced local write can be queued before a shared update and arrive afterward. Reusing stale run values in a profile save can then overwrite shared canonical data and propagate the regression to other pending runs.

**How to apply:** At the delayed write boundary, compare the original form snapshot, local edits, and current run record. Before saving a shared profile, compare the same edits against the latest profile and resolve each field independently. Verify after reload in both sync peers.
