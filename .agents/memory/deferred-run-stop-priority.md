---
name: Deferred run Stop priority
description: Preserve an operator's terminal Stop when a same-run control is waiting on form handoff or sync adoption.
---

When a same-run Pause or Resume is deferred behind form handoff or sync adoption, a newer Stop must replace that queued action. Keep the synchronization fence active until Stop resolves, and never retarget it to a different run.

**Why:** A browser journey showed that the Stop request could be lost while a same-run Resume was still deferred, leaving the run active without a lifecycle request.

**How to apply:** In run lifecycle scheduling, give terminal Stop priority over nonterminal same-run controls, preserve visible waiting feedback, and retain run-owner checks before applying the deferred action.
