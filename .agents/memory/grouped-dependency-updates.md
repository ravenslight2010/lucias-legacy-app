---
name: Grouped dependency updates
description: Guardrails for reviewing and combining grouped dependency upgrades.
---

Validate grouped dependency upgrades as one integrated branch on current main, not only as separate PRs. Regenerate the lockfile from the updated main dependency tree, then run the full tests, type checks, and production build. Keep enforced bundle budgets and cross-platform checks intact; do not lower a budget or weaken a test to accommodate an upgrade.

**Why:** Vite 8.4's default chunk assignment pushed the Home chunk over budget; an explicit static group for the Home form/calendar modules restored headroom without changing what loads on first use. TypeScript 7 also removed a compiler API constant used by a boundary test.

**How to apply:** Before merging dependency groups, update the later branch from main, resolve the lockfile with the package manager, and rerun checks against the combined versions. If Vite's output grouping changes, split only identified heavy modules and keep the static startup graph budget in force. Keep the TypeScript 6 compatibility alias pinned until consumers are migrated to the TypeScript 7 API.
