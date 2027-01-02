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

## Note-level findings triage (2027-01-02)

Read-only review of GitHub's code-scanning alerts for `refs/heads/main`,
`state=open`, paginated through all 12 pages. The snapshot returned 1,152 open
alerts: 1,118 notes, 32 warnings, and 2 errors. The warnings and errors are not
classified here; they remain separate from this note-level triage.

All 1,118 notes are `js/unused-local-variable` ("Unused variable, import,
function or class"). They form 70 rule-and-path groups: 1,068 notes in 54
actionable groups and 50 notes in 16 informational groups.

### Classification method and stale check

- **Actionable:** An unused declaration in application, library, or maintained
  tooling code. These are low-priority code-quality cleanup candidates, not
  security vulnerabilities.
- **Informational:** An unused declaration in an end-to-end or test-only file.
  It does not directly affect shipped runtime behavior; retain or remove it
  based on test readability.
- **Stale:** Use only when the alert is absent from the current analysis or its
  source path/finding no longer exists. No group met this criterion.

Every returned record was open, had category
`.github/workflows/readiness.yml:analyze`, and pointed to scan commit
`4d0dc793498c114932e099a6d4cc8bb3dee1d064`, the current `main` tip when queried.
All 70 source paths exist in that commit and in the current checkout. The alert
locations and messages identify the unused declaration in each group; no notes
were verified as stale. No alert was dismissed or closed.

### Groups by CodeQL rule and source path

Every row is rule `js/unused-local-variable`. Counts and first-to-last reported
source lines provide the per-group evidence.

| Source path | Notes | Classification | Reported lines |
| --- | ---: | --- | --- |
| `artifacts/api-server/src/lib/fieldChecks.ts` | 1 | Actionable | 10 |
| `artifacts/api-server/src/lib/observability.ts` | 1 | Actionable | 339 |
| `artifacts/api-server/src/lib/repairs/augustImportRepairs.ts` | 2 | Actionable | 1–2 |
| `artifacts/api-server/src/lib/repairs/remainingAugustImportRepairs.ts` | 2 | Actionable | 1–2 |
| `artifacts/api-server/src/lib/roles.ts` | 1 | Actionable | 181 |
| `artifacts/api-server/src/routes/ai.ts` | 2 | Actionable | 81–255 |
| `artifacts/api-server/src/routes/aiSummary.ts` | 1 | Actionable | 3 |
| `artifacts/api-server/src/routes/freezerSurplus.ts` | 1 | Actionable | 412 |
| `artifacts/api-server/src/routes/recipeQcReviews.ts` | 1 | Actionable | 2 |
| `artifacts/api-server/src/routes/roles.ts` | 4 | Actionable | 39–131 |
| `artifacts/api-server/src/routes/supervisorPin.ts` | 1 | Actionable | 2 |
| `artifacts/api-server/src/routes/sync.ts` | 3 | Actionable | 13–2491 |
| `artifacts/api-server/src/routes/warehouseSnapshot.ts` | 1 | Actionable | 15 |
| `artifacts/run-calculator/e2e/cross-device-smoke.spec.ts` | 2 | Informational | 37–202 |
| `artifacts/run-calculator/e2e/csp-production.spec.ts` | 1 | Informational | 11 |
| `artifacts/run-calculator/e2e/live-authority-continuation.spec.ts` | 1 | Informational | 39 |
| `artifacts/run-calculator/e2e/manager-action-queue-stale.spec.ts` | 1 | Informational | 70 |
| `artifacts/run-calculator/e2e/manager-attention.spec.ts` | 11 | Informational | 275–1053 |
| `artifacts/run-calculator/e2e/merge-alias-retarget.spec.ts` | 4 | Informational | 159–997 |
| `artifacts/run-calculator/e2e/mix-plan.spec.ts` | 2 | Informational | 283–3110 |
| `artifacts/run-calculator/e2e/packaging-recovery.spec.ts` | 1 | Informational | 158 |
| `artifacts/run-calculator/e2e/phone-layout.spec.ts` | 11 | Informational | 593–3002 |
| `artifacts/run-calculator/e2e/photo-count.spec.ts` | 1 | Informational | 28 |
| `artifacts/run-calculator/e2e/photo-spec-import.spec.ts` | 1 | Informational | 132 |
| `artifacts/run-calculator/e2e/qc-import-review-reload-badge.spec.ts` | 3 | Informational | 4–71 |
| `artifacts/run-calculator/e2e/qc-workflows-authenticated.spec.ts` | 2 | Informational | 314–315 |
| `artifacts/run-calculator/e2e/recipe-refresh-start-freeze.spec.ts` | 4 | Informational | 1580–3142 |
| `artifacts/run-calculator/e2e/screen-off-wake.spec.ts` | 4 | Informational | 63–6844 |
| `artifacts/run-calculator/scripts/check-ci-shards.mjs` | 1 | Actionable | 101 |
| `artifacts/run-calculator/src/App.tsx` | 1 | Actionable | 25 |
| `artifacts/run-calculator/src/components/AiCorrectionsCard.tsx` | 1 | Actionable | 3 |
| `artifacts/run-calculator/src/components/DataHealthWorkspace.tsx` | 1 | Actionable | 3 |
| `artifacts/run-calculator/src/components/IncidentsTab.tsx` | 1 | Actionable | 15 |
| `artifacts/run-calculator/src/components/InventoryTab.tsx` | 1 | Actionable | 670 |
| `artifacts/run-calculator/src/components/LineMapDashboard.tsx` | 11 | Actionable | 12–173 |
| `artifacts/run-calculator/src/components/ManageRunsPanel.tsx` | 1 | Actionable | 5 |
| `artifacts/run-calculator/src/components/ManageSettingsDialog.tsx` | 13 | Actionable | 29–437 |
| `artifacts/run-calculator/src/components/NamedRecipesManager.tsx` | 1 | Actionable | 80 |
| `artifacts/run-calculator/src/components/OperationalReportPanel.tsx` | 1 | Actionable | 5 |
| `artifacts/run-calculator/src/components/RolesManager.tsx` | 1 | Actionable | 3 |
| `artifacts/run-calculator/src/components/ScheduledDaysDialog.tsx` | 3 | Actionable | 16–110 |
| `artifacts/run-calculator/src/components/SetupContent.tsx` | 1 | Actionable | 73 |
| `artifacts/run-calculator/src/components/StaffRolesCard.tsx` | 2 | Actionable | 17–118 |
| `artifacts/run-calculator/src/components/live-stations/LiveDoughTabContent.tsx` | 1 | Actionable | 32 |
| `artifacts/run-calculator/src/components/live-stations/LiveFrontlineTabContent.tsx` | 1 | Actionable | 66 |
| `artifacts/run-calculator/src/components/live-stations/LivePackagingTabContent.tsx` | 2 | Actionable | 27–30 |
| `artifacts/run-calculator/src/components/live-stations/LiveRunTabContent.tsx` | 99 | Actionable | 1–1988 |
| `artifacts/run-calculator/src/components/live-stations/LiveSauceTabContent.tsx` | 1 | Actionable | 34 |
| `artifacts/run-calculator/src/components/live-stations/LiveSetupRecipesTabContent.tsx` | 193 | Actionable | 1–760 |
| `artifacts/run-calculator/src/components/live-stations/LiveStoppagesTabContent.tsx` | 197 | Actionable | 1–760 |
| `artifacts/run-calculator/src/components/live-stations/LiveSummaryTabContent.tsx` | 194 | Actionable | 1–957 |
| `artifacts/run-calculator/src/components/live-stations/stationShared.tsx` | 1 | Actionable | 6 |
| `artifacts/run-calculator/src/hooks/useOptimisticMixUpdates.ts` | 1 | Actionable | 10 |
| `artifacts/run-calculator/src/hooks/useRunTemplates.ts` | 1 | Actionable | 46 |
| `artifacts/run-calculator/src/pages/home.tsx` | 104 | Actionable | 1–16160 |
| `artifacts/run-calculator/src/pages/liveTabsSupport.tsx` | 197 | Actionable | 1–1756 |
| `artifacts/run-calculator/src/profileAutofill.ts` | 1 | Actionable | 393 |
| `artifacts/run-calculator/src/profileServerSync.ts` | 3 | Actionable | 18–42 |
| `artifacts/run-calculator/src/storage.ts` | 1 | Actionable | 1 |
| `lib/cheese-import/src/index.ts` | 1 | Actionable | 179 |
| `lib/db/src/schema/aiResultCache.ts` | 1 | Actionable | 1 |
| `lib/db/src/schema/auditLog.ts` | 1 | Actionable | 1 |
| `lib/db/src/schema/duplicateReviewGroups.ts` | 1 | Actionable | 1 |
| `lib/db/src/schema/operationalIntentLedger.ts` | 1 | Actionable | 1 |
| `lib/db/src/schema/qcWorkflowEvents.ts` | 1 | Actionable | 1 |
| `lib/db/src/schema/qualityChecks.ts` | 1 | Actionable | 1 |
| `lib/db/src/schema/webPush.ts` | 1 | Actionable | 1 |
| `lib/mixes/src/index.ts` | 1 | Actionable | 1251 |
| `lib/spec-export/src/index.ts` | 1 | Actionable | 227 |
| `scripts/src/browser-attempt-retention.test.mjs` | 1 | Informational | 94 |

No alert state changes were made. Cleanup of actionable notes should be handled
as code changes with normal regression testing, not by dismissing the alerts.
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

When a stored category is no longer configured, the report also lists every
stored analysis in that category with its analysis ID, commit SHA, and creation
date. This makes it possible to identify the exact records before any
owner-approved cleanup. It fails when a stored category is no longer
configured. Before merging that change, confirm the category is obsolete,
preserve the intended current category, and follow the approved manual cleanup
steps above. The check only reads analyses; it never deletes or edits them. If
GitHub does not return complete analysis metadata or the workflow uses a
dynamic/implicit category, the check fails instead of treating incomplete data
as a clean result.

An added category is reported as not stored yet, which is expected before the
new workflow has uploaded an analysis on the default branch. After merging,
run **Legacy automated readiness** on the default branch and confirm the new
category appears in the stored analysis list. That post-merge scan also verifies
that a removed category did not return.

### Local resolution of the CI shard checker note

The `js/unused-local-variable` note reported at line 101 of
`artifacts/run-calculator/scripts/check-ci-shards.mjs` was caused by an unused
`count` binding while iterating expected identities. The checker now iterates
the map's keys directly; inventory comparison and shard selection behavior are
unchanged. This corrects the checked-out source but does not alter the
historical GitHub alert snapshot above; a subsequent CodeQL analysis must report
the alert as fixed.

## Scheduled default-branch audit

The **Legacy automated readiness** workflow also audits CodeQL categories on
weekdays and when manually dispatched. It reads the configured upload
categories from the repository's default branch and compares them with the
categories in stored CodeQL analyses for that branch. This catches stored
category drift even when no pull request is open.

The audit job has read-only repository and code-scanning permissions. It reports
stored categories that are no longer configured as an error, including each
analysis ID, commit SHA, and creation date for those categories, and configured
categories without a stored analysis as a warning. It does not create, edit, or
delete analyses. Pull requests continue to use **Check CodeQL analysis
categories** to report category changes between the base and proposed workflow
configuration.
