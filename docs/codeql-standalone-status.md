# Why the standalone `CodeQL` status differs from `codeql / CodeQL analyze`

Investigated 2027-01-02 from GitHub's check-run, code-scanning analysis, alert,
and branch-protection APIs. Nothing on GitHub was changed.

## The two statuses answer different questions

| Status | Published by | Passes when |
| --- | --- | --- |
| `codeql / CodeQL analyze` (required) | GitHub Actions | The scan runs and its results upload |
| `CodeQL` (not required) | GitHub Advanced Security | Judges the uploaded results: compares the pull request's alerts and analysis categories with `main` |

A green Actions job therefore does not mean the scan found nothing.

## Cause

Two separate things appeared on the merged pull request (#92, head `cfeb83cc`).

1. **A leftover analysis category: "1 configuration not found".**
   `security.yml` used to run a second CodeQL job, published as
   `.github/workflows/readiness.yml:codeql`. #92 removed that job and kept
   `.github/workflows/readiness.yml:analyze`. The old category's analyses are
   still stored for `main`, so GitHub still expects it. On its own this gives a
   `neutral` result.
2. **New findings: the `failure` conclusion.** That run reported 4 new warnings
   and 109 notes. In #92's history, a run with a single new warning and missing
   categories was `failure` (`72b3c624`), while runs with missing categories and
   no new alerts were `neutral` (`1f54f118`, `1293e5fc`). The repository's
   failure threshold therefore appears to include warnings. This is inferred;
   the setting was not read directly.

The "configuration not found" title hides the second cause.

Ruled out for these two causes:

- **Upload permissions and infrastructure:** analyses uploaded with no error.
- **Current workflow configuration:** only `:analyze` has been uploaded for
  `main` since #92 merged. The query configuration did not change in #92.
- **A one-off stale status:** the next pull request reproduced it (below).

## Fresh run

#95 started after #92 merged (base `26a9ac2c`, head `596e9de5`, 2027-01-01):

- `codeql / CodeQL analyze`: `success`
- `CodeQL`: `neutral`, "1 configuration not found", naming
  `.github/workflows/readiness.yml:codeql`, with no new alerts listed

`neutral` is not a pass: GitHub says it "cannot determine the alerts introduced
by this pull request". This will not clear by itself.

## Side effect on `main`'s alert list

128 alerts still show as open on `main` only because of the old category:
114 high, 1 medium, 2 warnings and 11 notes. Each one is `fixed` in the current
`:analyze` instance and `open` only in the old `:codeql` instance. These are all
of the high and medium security alerts listed as open on `main` at the time of
investigation.

## Smallest safe remediation (needs the repository owner's approval)

Delete the old category's analyses on `refs/heads/main`. No workflow or branch
protection change is needed. Deletion cannot be undone.

At the time of investigation there were two, both for commit `24de3315`:
`2527150497` (delete first) and `2523861340` (last in the set, so it needs
`confirm_delete`).

1. Re-list the analyses and confirm the IDs and category still match. Confirm no
   `main` scan is running.
2. Keep a copy of each one:
   `gh api -H 'Accept: application/sarif+json' repos/ravenslight2010/lucias-legacy-app/code-scanning/analyses/ID > ID.sarif`
3. `gh api -X DELETE repos/ravenslight2010/lucias-legacy-app/code-scanning/analyses/2527150497`
4. `gh api -X DELETE 'repos/ravenslight2010/lucias-legacy-app/code-scanning/analyses/2523861340?confirm_delete'`
5. Never delete an `:analyze` analysis.
6. Verify on a new pull request, or a new run of one, that `CodeQL` no longer
   reports a missing configuration, and re-count the open alerts on `main`.

This removes cause 1 only. A pull request that introduces findings above the
threshold will still fail `CodeQL`, which is correct. Fix or individually review
those findings.

## Remediation result

The repository owner approved the cleanup. SARIF copies of analyses `2527150497`
and `2523861340` were saved before deletion. Both analyses were then deleted;
the current `main` analysis list contains `.github/workflows/readiness.yml:analyze`
and no `.github/workflows/readiness.yml:codeql` category. No `main` scan was
running during deletion, and the required branch-protection contexts were
unchanged.

A new attempt of the `pull_request` workflow for PR #95 uploaded analysis
`2529330557` on `refs/pull/95/merge`. It contains only the `:analyze` category,
and `codeql / CodeQL analyze` succeeded. PR #95 was already merged and closed,
so GitHub did not publish a fresh standalone `CodeQL` evaluation for an open
pull request.

The post-cleanup API recount returned 1,152 open alert records on `main`, all
under `:analyze`: 2 errors, 32 warnings, and 1,118 notes. This is the current
API count, distinct from the 128 records attributed to the retired category in
the earlier investigation snapshot.

## Ongoing category-change check

Pull requests run **Check CodeQL analysis categories**. It reads the CodeQL
upload categories declared in the base and proposed workflow files, then
compares them with categories in stored CodeQL analyses on the repository's
default branch. CodeQL `analyze` and `upload-sarif` steps must use one explicit
literal `category:` so the check can compare them without guessing.

The check reports:

- categories added to or removed from the proposed workflow configuration;
- categories still stored on the default branch but no longer configured; and
- configured categories that have not yet appeared in a default-branch analysis.

It fails when a stored category is no longer configured. Before merging that
change, confirm the category is obsolete, preserve the intended current
category, and follow the approved manual cleanup steps above. The check only
reads analyses; it never deletes or edits them. If GitHub does not return the
analysis data or the workflow uses a dynamic/implicit category, the check fails
instead of treating incomplete data as a clean result.

An added category is reported as not stored yet, which is expected before the
new workflow has uploaded an analysis on the default branch. After merging,
run **Legacy automated readiness** on the default branch and confirm the new
category appears in the stored analysis list. That post-merge scan also verifies
that a removed category did not return.
