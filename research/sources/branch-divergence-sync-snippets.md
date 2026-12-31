# Branch sync snippet-only sources

These sources were discovered in web search and used only for corroboration; full page fetches were not saved. Publication dates were not shown in search results (living documentation; accessed during this research in 2026).

## Control the concurrency of workflows and jobs — GitHub Docs
- URL: https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency
- Publication date: Not stated; living documentation.
- Search evidence: A concurrency group permits at most one running job/workflow at a time; workflow-level or job-level grouping is supported. Workflow syntax additionally warns that by default a newer pending run replaces an existing pending run, and current syntax documents queue: max (up to 100 pending) as an opt-in queueing option.

## Automatic token authentication — GitHub Docs
- URL: https://docs.github.com/en/actions/how-tos/security-for-github-actions/security-guides/automatic-token-authentication
- Publication date: Not stated; living documentation.
- Search evidence: GITHUB_TOKEN is a repository-scoped GitHub App installation access token. GitHub recommends limiting its permissions; an action can access github.token even if it is not explicitly passed, so job/workflow permissions should be explicit and minimal.

## Branch sync action — voidmason/branch-sync
- URL: https://github.com/voidmason/branch-sync
- Publication date: Not stated in search result; repository README (current at research time).
- Search evidence: README describes a base-to-head sync that pushes only when clean and opens a PR for source conflicts. It is a project-specific tool, not an official GitHub product; inspect maintenance, code and security before adopting.

## Sync Branches — gravwell/sync-branches
- URL: https://github.com/gravwell/sync-branches
- Publication date: Not stated in search result; repository README (current at research time).
- Search evidence: README says it opens PRs from source branch patterns to target branches, and notes its PR creation needs a PAT rather than GITHUB_TOKEN if the resulting PR workflows must run. Confirm this behavior against current GitHub token docs and repository policy before use.
