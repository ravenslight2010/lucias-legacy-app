---
name: CodeQL analysis categories
description: How stale GitHub CodeQL analysis categories affect pull request checks.
---

When consolidating CodeQL workflows, removing a duplicate job from the PR branch may not retire its analysis category from the default branch. Historical analyses can keep that category visible to GitHub's pull request comparison and produce a neutral “configuration not found” check even when the current analysis job succeeds.

**Why:** Workflow edits alone did not clear the stale base-branch category; the CodeQL check stayed neutral until the old analysis records were removed.

A missing category alone gives `neutral`; a `failure` titled "configuration not found" also has new alerts. A leftover category also keeps already-fixed alerts open on the default branch. See `docs/codeql-standalone-status.md`.

**How to apply:** Compare categories on the base and PR refs. Remove only categories no longer published by the intended workflow, ensure no default-branch scan is active, preserve the canonical category, then rerun the PR CodeQL analysis after cleanup.

For note-level findings, low severity alone is not evidence of staleness. Group
by rule and source path, then verify the active category, scan commit, and
current source before dismissing anything.

**Why:** Note-level records can all belong to the canonical analysis; low
severity and historical category cleanup are separate questions.

**How to apply:** Classify current notes by their rule and affected source;
close only findings proven absent from the current analysis or source.
