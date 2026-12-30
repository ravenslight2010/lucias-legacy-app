---
name: Auto-merge gate
description: The user's requirement for automatic pull-request merging.
---

Automatic merging should happen only when every check is green; a skipped check does not count as passing.

**Why:** The user said auto-merge should only work if all checks are green.

**How to apply:** Keep merge automation fail-closed and distinguish successful checks from skipped, cancelled, failed, or unavailable checks. Pull requests that change workflows, readiness logic, package test scripts, or browser test launchers require a human merge because a pull-request-controlled gate cannot authorize itself.
