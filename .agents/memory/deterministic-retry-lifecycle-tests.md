---
name: Deterministic retry and lifecycle tests
description: Avoid flaky fake-time retries and active-run browser assertions.
---

Retry tests using exponential backoff must control jitter as well as time; fake
timers do not make a `Math.random`-based schedule deterministic. Active-run browser
tests must explicitly advance server-owned timers and wait for canonical state,
including an acknowledged Pause, before checking a manual edit. A locally visible
value or an empty write queue alone does not stop the server from changing it.
Freezing the browser clock does not freeze the API's background scheduler; keep
the next server deadline outside the manual-edit window and wait for its
canonical correction response before continuing.
Slowing a case cadence also changes the simulated baseline total; preserve the
scenario's intended count by recalculating elapsed production time, not only the
next due interval.

**Why:** CI exposed an extra retry caused by real jitter and a stock-edit conflict
after automatic tracking changed the active run while the browser navigated.
The browser fake clock can hold its own timer while a server-owned cadence still
advances and rejects a manual correction. A slower fixture cadence can also
silently lower the baseline case total if the elapsed production time stays
unchanged.

**How to apply:** stub randomness in fake-timer tests. In browser fixtures, drive
the server test clock to a known due point, assert the authoritative update, stop
the run and confirm its canonical Pause before submitting a correction. When a
test intentionally keeps automatic tracking live, choose a cadence longer than
the edit window, recalculate the elapsed time needed for the same baseline, and
await the accepted canonical manual write.
