---
name: Main and Replit branch sync
description: The user's intended role for the remote Replit bridge branch.
---

The user created a remote `Replit` branch to help keep GitHub `main` and local `main` synchronized in both directions.

**Why:** the user explicitly described this as the branch's purpose.

**How to apply:** When reconciling these refs, use the bridge and preserve commit ancestry; verify local `main` and GitHub `main` end at the same commit.
