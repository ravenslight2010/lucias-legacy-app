# Research Notes: Keeping GitHub Branches Aligned

**Status:** complete
**Depth:** Quick

## Plan

- **Question:** What skill or repository automation will best prevent this project’s local `main`, GitHub `main`, and GitHub `Replit` bridge branch from drifting apart?
- **Scope:** Compare installed skills, GitHub-supported branch controls, safe synchronization automation, and ways to detect divergence. Do not change Git refs, workflows, or repository settings during research.
- **Audience:** The project owner and the person maintaining its GitHub/Replit workflow.
- **Deliverable:** A short, evidence-backed recommendation that separates agent guidance from automation that actually keeps refs aligned.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | GitHub-native branch protection and update controls | done | 6 |
| 2 | Automated synchronization and conflict-safe workflow patterns | done | 6 |
| 3 | Replit skills, local branch conventions, and divergence monitoring | done | 6 |

## Coverage Checklist

- [x] Does GitHub automatically update an ordinary non-fork bridge branch?
- [x] Which native branch settings reduce divergence without bypassing review?
- [x] Which automation can safely keep `Replit` current with `main`?
- [x] How should conflicts and failed syncs be surfaced without force-pushing?
- [x] Can an installed skill itself synchronize refs, or only guide an agent?
- [x] What lightweight signal would reveal divergence early?

## Findings Log

_[@key] markers reference sources in `research/branch-divergence-sources.json`; they become numbered citations in the final report._

### GitHub-native branch protection and update controls

- Branch rules and rulesets protect named/patterned branches; they do not update one branch from another [@github-protection] [@github-rulesets] [@github-pr-update].
- The PR-page Update branch action is user-triggered; “always suggest updating” only exposes the option [@github-pr-update] [@github-update-suggestions].
- Strict required checks block merging a stale PR; merge queues test a PR against the latest target but do not keep an ordinary bridge branch continuously synced [@github-protection] [@github-merge-queue] [@github-pr-update].
- GitHub's Sync fork feature is for a fork/upstream relationship, not the same-repository `Replit` branch [@github-fork-sync] [@github-rulesets] [@gh-repo-sync].

### Automated synchronization and conflict-safe workflow patterns

- A repository-owned workflow can run on pushes to `main`, on a schedule, and manually; scheduled workflows run from the default branch [@github-workflow-syntax] [@github-events] [@github-concurrency].
- Workflow pushes made with `GITHUB_TOKEN` do not trigger another push workflow; a token with broader write capability is not automatically preferable [@github-token] [@github-events] [@github-workflow-syntax].
- Serialize writers, fetch current tips per run, merge `main` into `Replit`, use a normal non-force push, and stop without pushing when conflicts occur [@github-concurrency] [@git-merge] [@github-rulesets].
- `gh repo sync` is source-repository to destination-repository fast-forward synchronization; its `--force` option hard-resets the destination, so it is not the right same-repository branch reconciler [@gh-repo-sync] [@git-merge] [@github-fork-sync].

### Replit skills, local branch conventions, and divergence monitoring

- Dynamic skill search returned no installed skill for GitHub branch synchronization; a project skill can standardize agent procedure but cannot itself schedule work [@replit-agent-skills] [@replit-routines].
- Replit Routines provide scheduled chat work, but official docs do not establish that they can safely run Git commands or push branches [@replit-routines] [@replit-agent-skills].
- `git rev-list --left-right --count A...B` gives the commits unique to each side, so a read-only report can detect ahead/behind drift without modifying refs [@git-rev-list] [@git-merge] [@github-workflow-syntax].
- Repository inspection found no branch-sync workflow. Readiness runs on PRs, `main` pushes, schedules, and manual dispatch. At the 2026-12-31 local-ref snapshot, local `main` was 133 commits ahead and 4 behind `origin/main`; local `Replit` matched `origin/Replit` and was 12 commits ahead of local `main`. Task work may move these refs.

## Conflicts & Open Questions

- The branch's actual rulesets, protection settings, and Replit integration permissions remain uninspected; these determine whether direct merge-push or a sync PR is allowed.
- Replit documentation does not establish whether Routines can safely execute scheduled Git pushes; keep that option unverified.
- The ongoing branch reconciliation may change the measured ahead/behind counts.

## Gaps

- Branch settings and integration permissions are documented as implementation prerequisites in the report's Limitations; no unresolved research claim is presented as settled.
