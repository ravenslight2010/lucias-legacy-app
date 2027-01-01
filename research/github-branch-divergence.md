# Keeping GitHub Branches Aligned

**Research Date:** 2026-12-31
**Depth:** Quick
**Sources Consulted:** 15

## Executive Summary

There is no installed Replit skill specifically for Git branch synchronization, and a skill would not solve the ongoing problem by itself. Replit describes Agent Skills as reusable instructions; Routines schedule recurring chat work, but the docs do not establish that a Routine can safely push Git branches. A small project skill could teach an agent to fetch, compare, merge, and verify branches, but GitHub Actions is the appropriate place for unattended checks or synchronization. [[1]](https://docs.replit.com/features/agent/skills) [[2]](https://docs.replit.com/chat/routines)

GitHub's native branch controls protect branches and gate pull requests; they do not continuously merge one ordinary branch into another. The “Update branch” control is a person-triggered pull-request action. Strict required checks block a stale pull request from merging, while a merge queue checks a change against the latest target at merge time. None of these keeps the `Replit` bridge branch or a local clone continuously current. [[3]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) [[4]](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/keeping-your-pull-request-in-sync-with-the-base-branch) [[5]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue)

Recommendation: finish the current reconciliation first. Then add a read-only scheduled divergence report for the remote GitHub `main` and `Replit` refs, plus a local pre-sync check for the Replit workspace's unpushed commits. Once the owner confirms which branch is authoritative and whether direct writes to `Replit` are allowed, add a narrowly scoped, non-force sync from `main` into `Replit` on main pushes and as a scheduled catch-up. Keep `Replit`-to-`main` promotion behind a reviewed pull request. This avoids a bot silently choosing between two branches that both contain unique work. [[6]](https://git-scm.com/docs/git-rev-list) [[7]](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) [[8]](https://docs.github.com/en/actions/concepts/security/github_token)

## Background

This repository uses GitHub `main` and `Replit` as distinct refs, with a local `main` checkout. The repository workflows currently include automated readiness for pull requests and `main` pushes, plus a schedule, but no branch-sync workflow. At the local ref snapshot checked on December 31, 2026, `main` was 133 commits ahead of and 4 behind `origin/main`; local `Replit` matched `origin/Replit` and was 12 commits ahead of local `main`. Those counts are a point-in-time observation, not a claim about the state after the ongoing branch reconciliation. [[6]](https://git-scm.com/docs/git-rev-list) [[7]](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax)

There are two different needs: detecting that refs have drifted, and choosing how to reconcile them. Detection can be read-only. Reconciliation needs an explicit direction and a conflict policy. In particular, updating `Replit` from `main` is not the same operation as promoting `Replit` changes to `main`. Treating both as an automatic “two-way sync” risks bypassing review or concealing conflicting work.

## Key Findings

### Finding 1: Skills and GitHub branch settings do not keep refs synchronized

No installed skill matched the requested branch-sync goal. Replit's docs describe skills as reusable instructions loaded when relevant. Routines provide recurring scheduled work in a chat, but Replit's documentation does not confirm that a Routine can safely execute Git merges and push repository branches. A custom project skill could standardize how an agent performs a requested sync; it cannot act as a background branch watcher on its own. [[1]](https://docs.replit.com/features/agent/skills) [[2]](https://docs.replit.com/chat/routines)

GitHub branch protection and rulesets can target `main`, `Replit`, or name patterns and require reviews, checks, or pull requests. They can also block force pushes. These settings govern whether changes are accepted; they are not a synchronization engine. GitHub's option to always suggest updating a pull-request branch only makes the update control available. The author or another writer still has to select it, and GitHub documents the control as updating a pull-request head from its base. [[3]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) [[9]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) [[10]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-suggestions-to-update-pull-request-branches) [[4]](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/keeping-your-pull-request-in-sync-with-the-base-branch)

Strict required checks prevent a pull request from merging while its head is behind the base. A merge queue can test the pull request against the latest target and queued changes before merging. Both improve merge safety, but neither continuously updates a standalone `Replit` branch. GitHub's “Sync fork” capability applies to a fork and its upstream repository, not two ordinary branches within this same repository. [[3]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) [[5]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) [[11]](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork)

### Finding 2: A repository-owned GitHub Actions workflow is the best fit for ongoing automation

GitHub Actions supports workflows triggered by pushes, schedules, and manual dispatch. Scheduled workflows run from the default branch, so the workflow must be present there; schedule timing can be delayed, making it suitable as a catch-up rather than a precise timer. A read-only monitor can fetch both remote refs and report commits unique to each side using `git rev-list --left-right --count`. [[7]](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) [[12]](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) [[6]](https://git-scm.com/docs/git-rev-list)

If the monitor later becomes a sync workflow, keep the direction explicit: merge `main` into `Replit`, never automatically push `Replit` into protected `main`. Give the job only the write access it needs. Serialize all writers to `Replit`, fetch the latest tips at run time, preserve merge ancestry, and use a normal push. If the merge conflicts or another writer advances `Replit`, stop without pushing; report the conflict or retry against the new tip. Never choose “ours” or “theirs” automatically and never force-push. [[7]](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) [[13]](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) [[14]](https://git-scm.com/docs/git-merge) [[9]](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets)

There is an important Actions detail: a push made using `GITHUB_TOKEN` normally will not start another `push` workflow. Therefore, do not assume that pushing a merge to `Replit` will launch the repository's normal CI. Run the needed validation in the sync workflow itself or deliberately dispatch a separate workflow. A GitHub App token or personal token can trigger follow-on events, but adds credential and permission management; use one only if the workflow truly needs it. [[8]](https://docs.github.com/en/actions/concepts/security/github_token) [[12]](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)

### Finding 3: Existing sync commands are not a replacement for a branch policy

`gh repo sync` synchronizes a source repository into a destination repository, updating the matching branch by fast-forward by default. Its `--force` option hard-resets the destination. That is not the right tool for merging `main` into `Replit` inside the same repository, especially when both have unique commits. The Git merge operation is the appropriate primitive for preserving both histories, with conflicts surfaced for human resolution. [[15]](https://cli.github.com/manual/gh_repo_sync) [[14]](https://git-scm.com/docs/git-merge) [[11]](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork)

## Analysis

The problem is not a missing skill; it is the absence of a continuously running repository policy that measures drift and reports it. A skill can reduce mistakes when someone asks for a sync, but it only helps when an agent is invoked. A scheduled workflow runs without a chat and can report exact ahead/behind counts. The current repo has no branch-sync workflow, so it presently relies on people or separate tasks to notice and reconcile changes.

The safest sequence is staged. First, finish the in-progress reconciliation so the branch tips have an agreed baseline. Next, add a read-only GitHub Actions workflow that compares the remote `main` and `Replit` refs, prints ahead/behind counts and the exact SHAs, and runs on a schedule and relevant branch pushes. It needs no write permissions and cannot damage history. It cannot see commits that exist only in an offline local Replit checkout, so pair it with a local pre-sync check that fetches the remote refs and compares local `main` and local `Replit` before pushing. A read-only report also provides evidence about how often the remote branches move independently before choosing an automation policy.

After the owner confirms the intended branch roles, automate only the safe direction. If `main` is authoritative and `Replit` is a bridge, a main-to-Replit merge can run on every `main` push plus a daily catch-up. Use a direct merge push only if branch settings permit it and a non-force push is accepted; otherwise create a sync pull request targeting `Replit`. The actual GitHub branch rules and current integration permissions were not inspected, so this research cannot choose between those two write paths. For the reverse direction, retain a reviewed `Replit`-to-`main` pull request and the existing required checks.

## Limitations

This research did not change branches, workflow files, repository settings, or the active reconciliation task. It did not inspect GitHub ruleset settings, branch protection, repository plan, or the exact permissions granted to Replit's GitHub connection. The Replit docs describe Routines as scheduled chat work but do not specify that they can safely push branches. Third-party branch-sync actions were not audited for code, permissions, or maintenance, so none is recommended here. The local ahead/behind counts may change after the current branch reconciliation.

## Recommendations

1. **Do not install a third-party skill as the fix.** No installed skill matched this need. If useful later, add a short project skill that requires agents to fetch all intended refs, display ahead/behind counts, confirm the sync direction, preserve merge ancestry, stop on conflicts, and verify the final refs. Treat that as procedure guidance only.
2. **Add a read-only branch-drift monitor first.** Run a GitHub Actions check from the default branch on a daily schedule and after relevant pushes to compare remote `main` and `Replit`, report the checked SHAs, and keep its token permissions read-only. Add a local pre-sync check for local-only commits, which GitHub Actions cannot see. Use both checks to detect a stale branch before conflicts accumulate.
3. **After the baseline is reconciled, add one-way automation if desired.** Merge `main` into `Replit` on main pushes and on a scheduled catch-up. Use a reviewed sync pull request if `Replit` is protected or if its direct-write policy is uncertain; otherwise use an ordinary merge and non-force push. Serialize runs and fail closed on conflicts.
4. **Keep `Replit`-to-`main` reviewed.** Require the repository's readiness checks and human approval for promotion to `main`. Do not let a sync bot push directly to `main`.
5. **Recheck the active reconciliation before implementation.** The current commit counts and whether a write workflow can pass branch protection may have changed since this report.

## Sources

1. [Agent Skills](https://docs.replit.com/features/agent/skills) — Publication date not stated; accessed 2026-12-31. Tier 1.
2. [Routines](https://docs.replit.com/chat/routines) — Publication date not stated; accessed 2026-12-31. Tier 1.
3. [About protected branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/about-protected-branches) — Publication date not stated; accessed 2026-12-31. Tier 1.
4. [Keeping your pull request in sync with the base branch](https://docs.github.com/en/pull-requests/how-tos/create-pull-requests/keeping-your-pull-request-in-sync-with-the-base-branch) — Publication date not stated; accessed 2026-12-31. Tier 1.
5. [Managing a merge queue](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue) — Publication date not stated; accessed 2026-12-31. Tier 1.
6. [git-rev-list documentation](https://git-scm.com/docs/git-rev-list) — Publication date not stated; accessed 2026-12-31. Tier 1.
7. [Workflow syntax for GitHub Actions](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax) — Publication date not stated; accessed 2026-12-31. Tier 1.
8. [GITHUB_TOKEN](https://docs.github.com/en/actions/concepts/security/github_token) — Publication date not stated; accessed 2026-12-31. Tier 1.
9. [Available rules for rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/available-rules-for-rulesets) — Publication date not stated; accessed 2026-12-31. Tier 1.
10. [Managing suggestions to update pull request branches](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-suggestions-to-update-pull-request-branches) — Publication date not stated; accessed 2026-12-31. Tier 1.
11. [Syncing a fork](https://docs.github.com/en/pull-requests/how-tos/work-with-forks/syncing-a-fork) — Publication date not stated; accessed 2026-12-31. Tier 1.
12. [Events that trigger workflows](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows) — Publication date not stated; accessed 2026-12-31. Tier 1.
13. [Control the concurrency of workflows and jobs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency) — Publication date not stated; accessed 2026-12-31. Tier 1.
14. [git-merge documentation](https://git-scm.com/docs/git-merge) — Publication date not stated; accessed 2026-12-31. Tier 1.
15. [GitHub CLI gh repo sync](https://cli.github.com/manual/gh_repo_sync) — Publication date not stated; accessed 2026-12-31. Tier 1.
