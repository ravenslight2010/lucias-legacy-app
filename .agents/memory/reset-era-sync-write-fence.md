---
name: Reset-era sync write fence
description: Protect server-empty state when a client adopts a reset while an old write is queued.
---

Before adopting a reset epoch, raise the client-side sync barrier, cancel queued and in-flight work, and clear retained manual-retry payloads. Keep a final send-boundary guard while reset recovery is active.

**Why:** A browser regression showed an in-memory pre-reset payload sent after the client had stored the new epoch. The server correctly accepted the matching epoch, so it could not infer that the payload was stale and the supposedly empty row was repopulated.

**How to apply:** When changing reset adoption, queue draining, or retry behavior, preserve the invariant that no pre-reset local snapshot can be sent with the newly adopted epoch. Keep an end-to-end check that the post-reset server row remains empty.
