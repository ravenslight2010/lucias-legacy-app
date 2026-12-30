---
name: Main and Replit branch sync
description: The user's intended role for the remote Replit bridge branch.
---

The user created a remote `Replit` branch to help keep GitHub `main` and local `main` synchronized in both directions.

When the local `Replit` branch contains unrelated commits ahead of its remote, create a task-only review branch from the intended remote base instead of pushing the local branch history.

For a local-only sync, merge local `Replit` into local `main`, then fast-forward local `Replit` to the resulting commit. Keep this separate from remote reconciliation and do not push.

**Why:** the user wants local Replit changes available on local `main` while keeping remote publication separate; pushing unrelated ahead commits can expose other task work.

**How to apply:** For local-only sync, back up both tips, merge preserving ancestry, resolve and test conflicts, then verify local `main` and `Replit` identify the same clean commit. Leave remote refs unchanged. For GitHub reconciliation, verify local `main` and GitHub `main` end at the same checked commit. Before pushing a focused review, compare the intended remote base with local history and isolate only the requested changes.
