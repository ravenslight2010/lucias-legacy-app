---
name: Deterministic retry and lifecycle tests
description: Avoid flaky fake-time retries and active-run browser assertions.
---

Retry tests using exponential backoff must control jitter as well as time; fake
timers do not make a `Math.random`-based schedule deterministic. Active-run browser
tests must explicitly advance server-owned timers and wait for canonical state,
including an acknowledged Pause, before checking a manual edit. A locally visible
value or an empty write queue alone does not stop the server from changing it.

**Why:** CI exposed an extra retry caused by real jitter and a stock-edit conflict
after automatic tracking changed the active run while the browser navigated.

**How to apply:** stub randomness in fake-timer tests. In browser fixtures, drive
the server test clock to a known due point, assert the authoritative update, stop
the run and confirm its canonical Pause before submitting a correction.
