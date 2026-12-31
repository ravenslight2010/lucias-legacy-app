# Research Notes: Keeping GitHub Branches Aligned

**Status:** researching
**Depth:** Quick

## Plan

- **Question:** What skill or repository automation will best prevent this project’s local `main`, GitHub `main`, and GitHub `Replit` bridge branch from drifting apart?
- **Scope:** Compare installed skills, GitHub-supported branch controls, safe synchronization automation, and ways to detect divergence. Do not change Git refs, workflows, or repository settings during research.
- **Audience:** The project owner and the person maintaining its GitHub/Replit workflow.
- **Deliverable:** A short, evidence-backed recommendation that separates agent guidance from automation that actually keeps refs aligned.

## Focus Areas

| # | Area | Status | Sources |
|---|---|---|---|
| 1 | GitHub-native branch protection and update controls | pending | -- |
| 2 | Automated synchronization and conflict-safe workflow patterns | pending | -- |
| 3 | Replit skills, local branch conventions, and divergence monitoring | pending | -- |

## Coverage Checklist

- [ ] Does GitHub automatically update an ordinary non-fork bridge branch?
- [ ] Which native branch settings reduce divergence without bypassing review?
- [ ] Which automation can safely keep `Replit` current with `main`?
- [ ] How should conflicts and failed syncs be surfaced without force-pushing?
- [ ] Can an installed skill itself synchronize refs, or only guide an agent?
- [ ] What lightweight signal would reveal divergence early?

## Findings Log

_[@key] markers reference sources in `research/branch-divergence-sources.json`; they become numbered citations in the final report._

### GitHub-native branch protection and update controls

- Pending source collection.

### Automated synchronization and conflict-safe workflow patterns

- Pending source collection.

### Replit skills, local branch conventions, and divergence monitoring

- No installed skill matched the initial dynamic search for GitHub branch synchronization; broaden the search and confirm the repo has no sync workflow.
- At the current local ref snapshot, `main` is 133 commits ahead and 4 behind `origin/main`; local `Replit` matches `origin/Replit`. Task work may move these refs during research.

## Conflicts & Open Questions

- Determine whether GitHub’s “update branch” or fork-sync features apply to this non-fork `Replit` branch.
- Compare an automatic merge push with a sync pull request, considering the project’s branch protections and review requirements.
- Determine how `GITHUB_TOKEN`-triggered runs behave for any follow-on workflows.

## Gaps

- Pending source collection and follow-up.
