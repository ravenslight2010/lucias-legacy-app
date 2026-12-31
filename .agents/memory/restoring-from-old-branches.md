---
name: Restoring work from old branches
description: Selective restores can silently undo deliberate retirements or routing decisions made on main.
---
Rule: when porting features from a diverged branch, treat main's tests and removal commits as the current decision; diff restored behavior against main before adapting any main test to fit.

**Why:** A restore brought back retired physical-device checks and redirected incident links away from the Summary queue; it surfaced only as browser failures.

**How to apply:** Permission to reintroduce retired features "if needed" is not a reason to override behavior that main explicitly tests.
