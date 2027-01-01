---
name: Sequential rebase conflicts
description: Rebase resolution may surface later conflicts in files already handled in earlier rounds.
---

A conflict resolved in one rebase round may reappear when a later replayed commit changes the same file. Each continuation can expose a new conflict set.

**Why:** the rebase applies commits sequentially, so one resolution only settles the current commit's conflict.

**How to apply:** Resolve only the current files, then check the conflict markers and working tree after every continuation. Do not assume a previously resolved path is finished until the rebase completes.
