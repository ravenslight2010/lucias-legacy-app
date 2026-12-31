---
name: Main and Replit branch sync
description: The user's intended role for the remote Replit bridge branch.
---

The user created a remote `Replit` branch to help keep GitHub `main` and local `main` synchronized in both directions.

When the local `Replit` branch contains unrelated commits ahead of its remote, create a task-only review branch from the intended remote base instead of pushing the local branch history.

For a local-only sync, merge local `Replit` into local `main`, then fast-forward local `Replit` to the resulting commit. Keep this separate from remote reconciliation and do not push.

For a requested full sync with GitHub `Replit`, merge `origin/Replit` into local `main`, fast-forward local `Replit` to the merge commit, then push that commit to `origin/Replit`. Do not push to GitHub `main` unless the user asks.

**Why:** the user uses a requested sync with GitHub `Replit` to mean pulling that branch into local `main` and pushing the reconciled result back to `Replit`; GitHub `main` remains a separate destination.

**How to apply:** Back up both tips, fetch and merge the intended remote branch preserving ancestry, resolve and test conflicts, then verify local `main`, local `Replit`, and `origin/Replit` identify the same commit. Confirm `origin/main` is unchanged unless explicitly included. For local-only sync, leave all remote refs unchanged. Before a focused review push, compare the intended remote base with local history and isolate only the requested changes.

The user approved requiring one approving review and the existing readiness check for GitHub `main`, enforced for administrators. `Replit` remains unprotected so automation can merge `main` into it directly.

**Why:** the user asked to keep Replit current without allowing promotions back to main to bypass review or required checks.

**How to apply:** retain the approval and readiness requirements on `main`; use reviewed pull requests for Replit-to-main promotions and normal, non-forced pushes only for main-to-Replit updates.
