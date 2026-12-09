---
name: Schedule re-import run snapshots
description: The V1 schedule re-import boundary between replaceable imported work and runs that must remain stable.
---

**Rule:** A schedule re-import replaces only untouched imported runs. Keep manual runs and every imported run that has started or ended, along with each kept run's saved values. Tombstone only the replaced imported run IDs so additive sync cannot restore them.

**Why:** Re-import is a plan refresh, not permission to erase production history or manual planning. Losing a started/completed run or its values would corrupt the active day; failing to tombstone a replaced import would duplicate it after sync.

**How to apply:** Preserve this rule in multi-day imports and any schedule re-import UI. Keep the today-only matching rule separate: rows matching already-started or completed runs are not duplicated, and only in-progress case-count changes can be offered for review.
