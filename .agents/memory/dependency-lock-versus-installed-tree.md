---
name: Dependency lock versus installed tree
description: How to resolve conflicting pnpm audit and installed-package views in this workspace.
---

Treat the workspace `pnpm-lock.yaml` and `pnpm audit` as the advisory baseline, not a pre-existing `node_modules/.pnpm/lock.yaml`. The installed tree can belong to a different project snapshot and `pnpm why` may report newer versions than the tracked lockfile resolves.

**Why:** During a dependency advisory review, `pnpm why` initially showed newer transitive packages than the tracked lock and audit. The root lockfile was authoritative; after updating it and reinstalling with `--frozen-lockfile`, the installed paths matched the fixed resolution.

**How to apply:** Verify vulnerable paths from `pnpm audit` and the tracked lockfile. After changing dependency rules, run a frozen install before using `pnpm why` to confirm the installed graph.
