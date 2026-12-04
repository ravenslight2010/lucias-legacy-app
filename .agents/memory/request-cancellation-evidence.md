---
name: Request cancellation evidence
description: Interpret short mobile cancellation reports without confusing browser cleanup with failed saves.
---
Very short cancellation reports are not by themselves evidence of a slow server,
failed save, or blocked synchronization. Development React Strict Mode and normal
view cleanup can deliberately cancel reads. Reproduce the owning read's lifecycle
before assigning a cause to a screenshot's incident.

**Why:** mobile reports showed cancellation waits of 1–38 ms while authenticated
API requests succeeded. Component and transport tests reproduced the same
diagnostic shape through startup cleanup and navigation. The incident collector's
sync category alone could label those reports "blocked"; it was not an observation
of the synchronization state machine.

**How to apply:** distinguish explicitly known cleanup from unexplained aborts;
never suppress all AbortErrors, infer success from an unfinished request, or
classify a deadline as cleanup. Preserve real network, timeout, and write failures.
Historical incident records do not prove a failure has recurred after a fix.
