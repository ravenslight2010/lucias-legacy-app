---
name: Server-computed values vs unsent edits
description: When cached server totals may be trusted again after a local edit
---

A newer server snapshot ID does not prove the server has a device's edit. Server
ticks and other devices advance the snapshot while the edit is still unsent.

**Why:** rejecting only the pre-edit snapshot passed unit tests but failed in a
browser on a running run, where the old totals came back under a new snapshot.

**How to apply:** trust server-derived values for an edited run again only once a
write built after the edit is accepted. Test this on a running run with writes blocked.
