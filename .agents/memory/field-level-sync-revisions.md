---
name: Field-level sync revisions
description: The consistency rule for stale edits to run-value fields across devices.
---

Use server-owned per-field monotonic revisions to decide whether a stale local edit may be replayed. Value equality alone cannot detect a peer edit followed by a restore to the original value. Fields without a remote revision fall back to the run-level winner; equal revisions do not authorize an unjournaled local overwrite.

**Why:** A restored value can look unchanged while representing a deliberate later correction; replaying an older edit would silently reverse that correction.

**How to apply:** Stamp each canonical run-value field change on every server write path, ignore client-supplied revision maps, and preserve local journals only for fields whose canonical revision has not advanced. For legacy or partial revision maps, use run timestamps to resolve unversioned fields so defaults or stale local storage do not become false edits.
