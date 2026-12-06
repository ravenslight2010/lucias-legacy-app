---
name: Grouped dependency updates
description: Guardrails for reviewing and combining grouped dependency upgrades.
---

Validate grouped dependency upgrades as one integrated branch on current main, not only as separate PRs. Regenerate the lockfile from the updated main dependency tree, then run the full tests, type checks, and production build. Keep enforced bundle budgets and cross-platform checks intact; do not lower a budget or weaken a test to accommodate an upgrade.

**Why:** A Vite 8.4 update exceeded the Home JavaScript budget, and a TypeScript 7 update broke Windows tests that use the TypeScript compiler API. Individually green dependency PRs also conflicted in the combined lockfile.

**How to apply:** Before merging dependency groups, update the later branch from main, resolve the lockfile with the package manager, and rerun the checks against the combined versions.
