---
name: Main and Replit branch sync
description: The user's intended role for the remote Replit bridge branch.
---

The user created a remote `Replit` branch to help keep GitHub `main` and local `main` synchronized in both directions.

When the local `Replit` branch contains unrelated commits ahead of its remote, create a task-only review branch from the intended remote base instead of pushing the local branch history.

**Why:** the user described the bridge's purpose, and pushing unrelated ahead commits can expose work from a separate task in a focused review.

**How to apply:** When reconciling these refs, use the bridge and preserve commit ancestry; verify local `main` and GitHub `main` end at the same commit. Before pushing a focused review, compare the intended remote base with the local branch and isolate only the requested task changes when they diverge.
