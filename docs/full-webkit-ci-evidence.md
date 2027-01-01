# Full-browser Playwright WebKit verification

## Evidence scope and platform boundaries

This file records hosted runs, their tested revisions, and the browser and
operating-system evidence each run actually produced. Older entries are
historical; only a completed run for the current pull-request head or `main`
revision verifies that revision.

The required full Playwright Chromium and WebKit regression shards run on both
Linux and Windows. Firefox and branded Google Chrome Stable have separate
Playwright lanes. A macOS WebKit PWA handoff and a native Safari WebDriver smoke
are separate checks; Playwright WebKit is not Safari. Mobile layouts and PWA
behavior use browser/device emulation. No physical Android or iOS endpoint is
required or covered. Use each run's job summaries and retained artifacts for
platform-specific evidence, and report cancelled or unavailable jobs as such.

## Previous 241-case WebKit calibration

The 241-case contract below is historical calibration evidence, not the current
browser inventory.

The reviewed contract at the time contained **241 identities**. All four WebKit
shards passed in the
[fresh calibration run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/50451600724)
at revision `031005cc673b210e0e9a56c3345d9765d4817044`. Built-in shard counts
were **70 / 73 / 39 / 59**; all 241 cases passed with zero retries, skips,
flaky cases, or errors.

The checked-in measured manifest was generated from those four reports. Its
measured assignments contain **46 / 70 / 66 / 59** cases with estimated summed
test durations of **1,269,751 / 1,273,765 / 1,270,496 / 1,269,632 ms**. The
4,133 ms spread is an estimate from successful case durations, not a measured
wall-time comparison of the new assignments.

An earlier successful calibration used
[run 50421954944](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/50421954944)
at revision `a6987efd27167724229f5c07657c721903bebbfd`. It also passed all 241
identities; its 96 / 17 / 67 / 61 built-in split and measured manifest were
superseded by the later calibration above.

The 251-case cold- and warm-cache results below are historical evidence for the
previous contract and should not be used as current-inventory evidence.

## Current branch inventory

The rebased source currently discovers **243 Chromium** and **243 Playwright
WebKit** identities, with each identity assigned exactly once across four
shards for its engine. Local discovery and shard-inventory checks pass. This
confirms selection and assignment only; it does not claim the tests passed on a
hosted runner.

## Rebased pull-request run before CI source snapshots

[Readiness run 52062444857](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52062444857)
tested pull request head `70f66ee0b797c5ef3567506f3ff17487e5e4cba0` against
Replit base `2d2b6ea34fee264cd0a45a7a37dfcd947f525a91`. All 94 job records
completed: **85 succeeded, 9 failed, 0 skipped, and 0 cancelled**. The readiness
summary correctly failed closed: workspace, browser, and mobile failed; the
other ten required gates passed. This run predates the tracked CI snapshots and
bounded native-Safari render wait now on this branch.

The Linux and Windows matrices each selected all **243 Chromium** and
**243 Playwright WebKit** identities exactly once over four shards. The shard
assignments were Chromium **78 / 33 / 70 / 62** and WebKit
**48 / 70 / 66 / 59**. All 16 full-browser summary steps passed their inventory
and skip checks. Twelve full shards passed; four had browser assertion
failures:

| Platform and engine | Shard result |
| --- | --- |
| Windows Chromium | 4/4 passed |
| Linux Chromium | 3/4 passed; shard 3 had one failed sauce-recipe Start transition |
| Windows Playwright WebKit | 2/4 passed; shard 2 had one Mix Plan card timeout and shard 4 had one warehouse-staging convergence failure |
| Linux Playwright WebKit | 3/4 passed; shard 4 had two freezer/Packaging convergence failures |

Those browser failures did not omit tests or change assertions. A separate
Windows WebKit tablet-authority lane also failed its delivery-state assertion.
They are product-flow failures surfaced by the matrix, not skipped or cancelled
workflow checks.

Other platform evidence from the same run:

- Focused Firefox and phone-touch emulation passed on Linux and Windows.
- Branded **Google Chrome Stable 159.0.8154.112** passed 4/4 on Linux
  (`ubuntu24`) with its branded runtime identity verified. It is distinct from
  Playwright Chromium.
- Native Safari ran on macOS (`macos-15`) but failed its sign-in-screen
  assertion after navigation. The script read the page only once immediately
  after navigation; this branch now waits up to 15 seconds for the same React
  sign-in assertion, without relaxing it. A later hosted run must verify that
  change.
- Linux and Windows workspace gates failed because the latest Replit base added
  skill-evaluation manifests that referenced ignored `.local/` files absent from
  GitHub checkouts. This branch now includes exact, digest-checked tracked
  snapshots of the three installed-local guides; the next hosted run must verify
  them.

The run is diagnostic rather than a green readiness result. Its complete
platform matrix and failures are recorded so later runs can be compared without
mistaking product assertions, browser startup, or missing CI sources for
cancelled tests.

## Rebased pull-request run with tracked snapshots

[Readiness run 52071146469](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52071146469)
tested pull request head `9d24d31daa7c9b0666897b545857cc2ec909e37f` against the
same Replit base `2d2b6ea34fee264cd0a45a7a37dfcd947f525a91`. It completed in
about **80m 40s** from workflow creation through the final gate. The 94 job
records ended with **87 succeeded, 6 failed, 1 cancelled, and 0 skipped**.
Readiness correctly failed closed.

The full matrix selected all **243 Chromium** and **243 Playwright WebKit**
identities exactly once across four shards on each of Linux and Windows. All
16 shard reports confirmed complete assignments with **zero skipped cases**.
Thirteen full shards passed; the three failures were unchanged application
assertions:

| Platform and engine | Shard result |
| --- | --- |
| Windows Chromium | 4/4 passed |
| Linux Chromium | 3/4 passed; shard 4 found a dough-calculation mismatch after a speed change and screen wake |
| Windows Playwright WebKit | 3/4 passed; shard 4 did not converge after a warehouse staging item was unchecked |
| Linux Playwright WebKit | 3/4 passed; shard 4 did not confirm run-bound freezer receipts across five runs |

The two workspace failures came from the reference checker treating tracked
evaluation snapshots as active project guides. The snapshots themselves passed
their source-digest checks. The checker now excludes only
`docs/skill-evaluation/snapshots/` from project-guide reference validation;
active guides remain validated, and the snapshot digest contract remains
enabled. The updated local readiness suite passes **120/120** tests; the next
hosted run must verify this correction on both operating systems.

Other completed evidence:

- Focused Firefox and phone-touch emulation passed on Linux and Windows.
- Branded **Google Chrome Stable 159.0.8154.112** passed 4/4 on Linux
  (`ubuntu24`), with the runtime verified as branded Chrome rather than
  Playwright Chromium.
- Native **Safari on macOS 15** passed its sign-in smoke and verified its
  Safari/WebDriver identity. The bounded wait now lets the same sign-in
  assertion observe the rendered React page.
- The macOS Playwright WebKit PWA emulation job was cancelled before a runner
  was assigned and produced no step logs. The separate macOS WebKit offline
  handoff passed 43 cases; the Linux and Windows Playwright PWA lanes also
  passed. The cancelled job remains unavailable evidence, not a pass.

The three browser failures are product/test-flow assertions, not missing shard
assignments or workflow cancellations. No assertions were weakened. This run
also verifies the added Windows full-browser lanes, but it is not a green
readiness result: the snapshot-reference fix and the cancelled macOS PWA job
still need hosted verification on a later revision. The complete
platform-specific run remains diagnostic evidence rather than acceptance of
the application failures.

## Rebased pull-request run after the snapshot-check correction

[Readiness run 52079886944](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52079886944)
tested pull request head `d58f0ab64caf94609d815f64803659209cf179b7` against
Replit base `2d2b6ea34fee264cd0a45a7a37dfcd947f525a91`. It ran for about
**80m 02s**. The 94 job records ended with **87 succeeded, 6 failed, 1
cancelled, and 0 skipped**. Both Linux and Windows workspace gates passed,
confirming the tracked snapshots and project-guide exclusion. The readiness
result failed closed.

All 16 full-browser reports again verified complete assignments and **zero
skipped cases** across the four-shard, 243-identity Chromium and WebKit suites
on both Linux and Windows. Thirteen full shards passed; three Windows shards
failed application assertions:

| Platform and engine | Shard result |
| --- | --- |
| Windows Chromium | 3/4 passed; shard 4 saw the paired Packaging correction remain at 47 cases where the test expected 46 after wake/reload |
| Linux Chromium | 4/4 passed |
| Windows Playwright WebKit | 2/4 passed; shard 1 did not show Ingredient Detail after a rapid recipe switch, and shard 4 did not preserve the expected split-timer value through a paired run |
| Linux Playwright WebKit | 4/4 passed |

Two additional focused Windows browser lanes failed assertions: the phone
sync-recovery case lost its page context during navigation, and the desktop
WebKit authority case did not receive the expected rejected delivery state.
These are application/test-flow failures, not missing shard assignments.
Assertions and timeouts were not weakened.

Other completed evidence:

- Branded **Google Chrome Stable 159.0.8154.112** passed 4/4 on Linux with its
  branded runtime identity verified.
- Native **Safari on macOS 15**, the separate macOS Playwright WebKit PWA
  emulation, and the macOS WebKit offline handoff all passed.
- Focused Firefox passed on Linux and Windows; phone-touch emulation passed on
  both operating systems.

The separate cold Chromium/WebKit setup job hit its **20-minute job timeout**
while apt was still downloading system dependencies: the log showed 97.8 MB of
222 MB retrieved. Browser launch verification therefore did not run. This is
cancelled/unavailable setup evidence, not a browser-test pass or a full-matrix
failure. The local workflow correction now scopes that extra smoke to browser
toolchain changes, scheduled checks, and manual dispatch, reports intentional
omissions, and gives a selected smoke a longer timeout. The required full
browser regression matrix remains on every pull request and main push.

## Full hosted run with cold-install and macOS runner evidence

[Readiness run 52089063195](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52089063195)
tested pull request head `31992f8501e5fa5e8eafb2a4e683ae1b9abd9f0c` against
Replit base `2d2b6ea34fee264cd0a45a7a37dfcd947f525a91`. It ran for about
**90m 13s**. The 94 job records ended with **83 succeeded, 10 failed, 1
cancelled, and 0 skipped**; the readiness result failed closed. Both Linux
and Windows workspace gates passed.

All 16 full-browser summaries completed successfully and reported no skipped
cases across the 243-identity Chromium and WebKit inventories on Linux and
Windows. Thirteen full shards passed:

| Platform and engine | Shard result |
| --- | --- |
| Windows Chromium | 4/4 passed |
| Linux Chromium | 4/4 passed |
| Windows Playwright WebKit | 2/4 passed; shard 3 timed out waiting for the guarded Undo receipt, and shard 4 did not converge after a warehouse staging check/uncheck |
| Linux Playwright WebKit | 3/4 passed; shard 4 did not preserve the expected split-timer state through a paired run |

Six additional focused browser lanes had application assertions fail, including
schedule-save, recipe-picker, live-authority, and authority viewport flows.
Assertions were not weakened. These failures and the three full-shard failures
are separate from missing assignments or skipped test cases.

The cold browser setup smoke ran on an empty Playwright browser directory and
passed: Chromium 161.0.8219.4 and WebKit 27.2 both launched successfully.
Native Safari on macOS 15, the macOS WebKit offline handoff, branded Google
Chrome Stable, and focused Firefox on Linux and Windows also passed.

The separate macOS Playwright WebKit PWA emulation job was cancelled after
waiting 15 minutes without a runner; it had no runner name or steps. Native
Safari and the offline handoff both obtained macOS runners and passed. This is
unavailable PWA-emulation evidence, not a pass. The follow-up revision
sequences PWA emulation after native Safari, while keeping it runnable if Safari
fails, to reduce simultaneous macOS runner contention; the next run verifies
that sequence.

## Hosted run after macOS PWA scheduling correction

[Readiness run 52099464382](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52099464382)
tested head `a5d6b7d800e749fd20c041c9927ba9625e70cbfb` against Replit base
`2d2b6ea34fee264cd0a45a7a37dfcd947f525a91`. It ran for about **79m 07s**.
All 94 job records completed: **88 succeeded, 6 failed, 0 cancelled, and 0
skipped**. Readiness failed closed on five browser lanes plus its aggregate
result.

Fourteen of the 16 full-browser shard jobs passed. All 16 completed their
coverage summaries; 15 summaries succeeded, while Linux Chromium shard 4's
summary failed closed because its report contained test-level skips:

| Platform and engine | Shard result |
| --- | --- |
| Windows Chromium | 4/4 passed |
| Linux Chromium | 3/4 passed; shard 4 reported 62 assigned, 60 attempted, 59 passed, 1 failed, 2 skipped, and 0 runner errors |
| Windows Playwright WebKit | 3/4 passed; shard 4 again failed the warehouse staging check/uncheck convergence assertion |
| Linux Playwright WebKit | 4/4 passed |

The Linux Chromium failure was a visual snapshot mismatch in the desktop
production-state comparison (243 differing pixels, about 1%). That test runs in
a serial group, so its later `phone compact presentation and stop dialog` and
`tablet portrait and landscape compact presentation` cases were skipped. The
summary reported those skips and failed the shard; it did not present partial
coverage as a pass.

Three additional focused Windows lanes failed assertions in sync recovery and
WebKit authority flows. No application assertion or visual baseline was
changed to make the new operating-system lanes pass.

The cold browser setup smoke passed again. Native Safari on macOS, the macOS
WebKit offline handoff, and branded Chrome passed; Firefox passed on Linux and
Windows. Most importantly, the macOS Playwright WebKit PWA emulation started
three seconds after native Safari completed, obtained a runner, and passed.
There were no cancelled jobs in this run.

## Hosted run before the latest sync fixes

[Readiness run 52205517264](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52205517264)
tested pull request head `f74ef967ba84fef3bc3ef0c0c9ca7ced6e6dfc50` on
2026-12-28 (attempt 1) and ran for about **79m 11s**. All 94 job records
completed: **86 succeeded, 8 failed, 0 cancelled, and 0 skipped**. The failures
were seven browser jobs and the fail-closed readiness summary. The run predates
the later sync-route, acknowledgement, and regression-test changes now carried
by the rebased branch; it is diagnostic evidence, not verification of that
current revision.

The Linux Chromium matrix passed all four shards. The other full-browser
results were:

| Platform and engine | Shard result |
| --- | --- |
| Windows Chromium | 2/4 passed; shard 1 lost the split transit edit and shard 3 had two assertions fail |
| Linux Playwright WebKit | 3/4 passed; shard 4 did not persist the split transit values |
| Windows Playwright WebKit | 2/4 passed; shard 1 did not activate the Cheese settings tab and shard 4 did not persist a staging uncheck |

Windows Chromium shard 3 also reported 12 later cases as not run after its
earlier serial failures. This is test-level incomplete coverage, not a skipped
workflow job; readiness remained failed. The focused Windows sync-recovery lane
also hit a page-navigation race while dispatching wake signals, and the focused
schedule-save lane reused a brand-control locator across a native-select to
touch-picker change.

The separate phone-touch emulation lanes on Linux and Windows, Firefox on both
operating systems, branded Google Chrome, native Safari on macOS, macOS WebKit
PWA emulation, and the macOS WebKit offline handoff all passed. These results
identify the actual browser/platform checks and do not claim physical iOS or
Android-device evidence.

## Accepted cold- and warm-cache verification

Both final runs used commit `e2cb64d5a889a009481ec3465f3ad6035bbdd3f1` and the
same complete Chromium/WebKit contract:

- [Cold browser-cache run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/49950361962)
- [Warm exact-cache run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/49956456376)

Chromium and Playwright WebKit each discovered the same **251 identities** and
verified every identity appears exactly once across that engine's four shards.
All 502 cases passed in each run. Both engines had zero failures, skips,
retries, flaky cases, or runner errors. Chromium assertions and inventory were
preserved; no case was excluded or weakened.

| Engine/shard | Cases | Cold test time | Cold runner time | Warm test time | Warm runner time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 1 | 103 | 23.8m | 25m14s | 24.0m | 25m41s |
| Chromium 2 | 9 | 5.5m | 7m06s | 5.5m | 6m51s |
| Chromium 3 | 75 | 16.8m | 18m28s | 15.4m | 16m58s |
| Chromium 4 | 64 | 12.3m | 14m09s | 12.5m | 13m44s |
| Playwright WebKit 1 | 50 | 17.0m | 18m52s | 17.6m | 19m30s |
| Playwright WebKit 2 | 66 | 17.1m | 18m41s | 17.6m | 19m10s |
| Playwright WebKit 3 | 50 | 16.4m | 17m55s | 17.6m | 19m21s |
| Playwright WebKit 4 | 85 | 16.9m | 18m36s | 19.9m | 21m28s |
| **Chromium total** | **251** | — | **64m57s** | — | **63m14s** |
| **Playwright WebKit total** | **251** | — | **74m04s** | — | **79m29s** |
| **All browser jobs** | **502** | — | **139m01s** | — | **142m43s** |

The WebKit assignments use measured successful case durations, not inherited
Chromium weights. The table's WebKit counts and times record the assignments
used during the successful source runs: **50 / 66 / 50 / 85**; their cold
test-time spread was 16.4–17.1 minutes, and the warm spread was 17.6–19.9
minutes. Chromium remains assigned **103 / 9 / 75 / 64** cases.

After those runs, the checked-in assignment was recalculated from all four
successful WebKit reports in the warm run
([run 49956456376](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/49956456376),
revision `e2cb64d5a889a009481ec3465f3ad6035bbdd3f1`). The updated shard counts
are **69 / 56 / 59 / 67**. Their estimated summed case durations are
**1,075,153 / 1,075,434 / 1,075,426 / 1,074,763 ms**, spanning 1,074,763 to
1,075,434 ms (a **671 ms / 0.06%** estimated spread). This is a recomputed
case-time estimate, not a measured run using the new assignments; a later
routine CI run will provide the actual shard wall-time comparison. The
manifest's exact-once selection was validated against the 251-case contract.

The cold run skipped browser-cache restore and installed/verified the required
engine revisions. The warm run restored the exact compatible versioned cache
for all eight jobs (`PLAYWRIGHT_CACHE_HIT: true`); matched keys were scoped by
OS, architecture, runner image, Node major, lockfile, and engine. Browser
assets alone are cached. Each shard keeps its own disposable PostgreSQL
service, API, web server, accounts, sessions, reports, and failure artifacts.
No mutable test data or report state is shared.

Cold matrix wall time was 39m55s; warm matrix wall time was 42m08s. With the
current four-job parallelism, comparing those observations with the longest
Chromium runner job estimates roughly 15–16 minutes of added elapsed time per
full matrix from the four WebKit shards. This is an estimate, not a controlled
Chromium-only A/B. The WebKit jobs add 74m04s cold and 79m29s warm in summed
runner time; these are runner-minute measurements, not a dollar-cost quote.
The exact-cache path reduced aggregate browser restore/verification setup by
about 37 runner-seconds in this sample, but that small saving did not reduce
overall matrix time because job and test durations varied. One cold WebKit
container-image pull retried and recovered; no browser job failed.

These results are from **Playwright WebKit** on the historical Linux runner, not
native Safari or physical iPhone/iPad coverage.

## Browser setup and retained evidence

The historical cache-calibration runner was pinned to Ubuntu 24.04. Cache fallback preserves the same
compatibility boundaries as the exact key, so a WebKit lane cannot restore a
Chromium-only cache. Playwright still verifies browser revisions and installs
host dependencies on warm hits. The manually dispatched `cold_browser_cache`
input bypasses browser restoration; a warm run uses the same branch and fresh
disposable data.

JSON and HTML reports, safe error context, and failure screenshots remain in
per-lane GitHub artifacts for 14 days. Raw Playwright traces are not uploaded
from either GitHub browser workflow because they can contain authenticated
cookies. Job summaries distinguish attempted coverage from skips and
never-started cases, include retries, and identify cold, compatible-restored,
and exact-hit caches.

## Historical diagnostics (superseded)

The following entries record earlier repair attempts and are **not current
status**. The accepted results above supersede their older case counts,
pending-work statements, and runtime measurements.

## First cold-cache findings

- Chromium shard 2 passed 9/9 cases without skips or retries; browser-test wall
  time was 321.148 seconds.
- Chromium shard 1 completed 102 cases: 99 passed and 3 failed (break-planning
  estimate, completed-history archive, and Data Health undo); test wall time
  was approximately 24.4 minutes.
- Chromium shard 3 reported failures in multi-device reset recovery and the
  narrow-phone update dialog. Chromium shard 4 reported wake/recovery and
  stale-base convergence failures, plus absent screenshot references. These
  results are not a clean baseline for accepting parity or runtime budgets.
- WebKit shard 2 attempted all 9 cases: 7 passed and 2 failed, with no skips or
  retries; browser-test wall time was 336.380 seconds.
- Both WebKit failures expected an injected first-save 503 for Mix Plan, but
  the trace recorded a real successful POST to the API instead. The fixture
  blocks service workers for these WebKit transport-fault cases so `page.route`
  owns the injected response. Chromium's configured worker policy, all
  assertions, and PWA handoff worker coverage are preserved.
- [The bounded verification run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47706645499)
  verified that correction: WebKit shard 2 passed 9/9, including both previously
  failing retry cases, without skips or retries. This run also had a cache miss:
  its new sibling branch could not see the cold run's branch-scoped cache.
  It is **not** warm-cache timing evidence.
- WebKit shard 1 completed all 102 cases: 79 passed and 23 failed, with test
  wall time approximately 31.8 minutes. Further synthetic-response cases
  bypassed their mocks; a test called Chromium-only CDP; WebKit's accessibility
  scan found insufficient dark-mode warning contrast. Reload-related
  diagnostics, a screenshot exceeding WebKit's dimension limit, and additional
  user-flow failures also require investigation. These are not accepted parity
  or final cost measurements.

### Completed cold full-engine jobs

These measurements include failed cases and inherited never-started cases.
They describe the diagnostic run, **not accepted or balanced CI performance**.
Runner time is measured from GitHub job start to completion, excluding queue
time; test-step time comes from the `Run isolated browser lane` timestamps.

| Engine/shard | Passed | Failed | Skipped / not run | Test step | Runner time |
| --- | ---: | ---: | ---: | ---: | ---: |
| Chromium 1 | 99 | 3 | 0 | 24m26s | 26m11s |
| Chromium 2 | 9 | 0 | 0 | 5m22s | 6m52s |
| Chromium 3 | 56 | 2 | 16 | 14m33s | 16m07s |
| Chromium 4 | 53 | 8 | 2 | 13m23s | 14m43s |
| Playwright WebKit 1 | 79 | 23 | 0 | 31m51s | 33m47s |
| Playwright WebKit 2 | 7 | 2 | 0 | 5m38s | 6m59s |
| Playwright WebKit 3 | 46 | 12 | 16 | 26m04s | 27m27s |
| Playwright WebKit 4 | 36 | 23 | 4 | 20m19s | 21m51s |

Chromium attempted 230/248 cases (217 passed, 13 failed). Playwright WebKit
attempted 228/248 (168 passed, 60 failed). The four full-WebKit jobs added
90m04s of runner time; the Chromium jobs used 63m53s. The longest WebKit job
was 33m47s versus Chromium's 26m11s, excluding queue contention. This is not
an A/B measurement of whole-workflow completion time or a dollar-cost quote.
Many failing durations and the inherited unbalanced partition make these
numbers unsuitable for accepting the final cost.

The two live-status recovery cases run in both full-browser projects as well as
the phone project. The 15 WebKit skips in this failed diagnostic run were
never-started cases after earlier failures in serial groups, not project-gated
cases. A complete attempted-coverage result still requires a green run with no
failure cascades and no weakened assertions.

### Confirmed same-branch warm-cache path

[The same-branch full-WebKit verification](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47708892926)
restored the exact versioned browser key; the logs explicitly show the cache
hit and restored key. The installer still checked browser revisions and
installed runner dependencies.

WebKit shard 2 passed all 9 assigned cases with zero failures, skips, retries,
or runner errors. JSON browser wall time was 357.278 seconds; total runner
time was 7m19s. The browser setup steps took 3 seconds to restore plus 26
seconds to install/check dependencies, versus the cold job's 34-second
installation and 2-second save. These are single observations, not a proven
cache speedup: despite the shorter setup, this warm shard's total runner time
was 20 seconds longer than its cold counterpart.

The other full shards were still running when this result was recorded.
Complete warm coverage, final calibrated weights, a green Chromium baseline,
and acceptable matrix cost remain unverified.

## Compatibility corrections awaiting verification

- Use the same narrow transport fixture for the demonstrated rejected-response
  tests in audit exports, freezer surplus, manager counts, enrichment outage,
  ignore undo, photographed imports, profile-bootstrap holds, and field-check
  diagnostics. It only blocks workers for WebKit cases using synthetic
  responses; the full-inventory PWA cases still use actual workers.
- Preserve Chromium's original CDP throttle and budgets. WebKit's slow-3G
  measurement uses a loopback-only streaming HTTP proxy with 400 ms latency and
  shared 500 Kbps upload/download rates. Unit checks cover aggregate concurrent
  throughput, upload and latency, raw response preservation, live SSE delivery,
  and refusal of unapproved origins. No network-budget assertion was changed.
- Correct the parser warning's light/dark text colors rather than filtering
  its accessibility violation.
- Preserve oversized WebKit diagnostic screenshots as complete bounded tiles
  with a coordinate manifest, rather than truncating the image or allowing
  WebKit's 32767-pixel limit to prevent later assertions. Chromium screenshots
  and ordinary-size WebKit screenshots retain their original behavior.
  This helper's unit checks pass; it was added after the warm dispatch and
  still needs an actual WebKit execution.

## Approved shared-baseline repairs

The existing Chromium failures are being repaired in this task before final
parity or runtime acceptance:

- Data Health used an optional source-reconciliation report unconditionally,
  crashing against the archived API that does not implement it. The workspace
  now explicitly says that report is unavailable and unverified, without
  inventing a clean result. Existing independent findings and repair/undo
  behavior remain available. The full original repair/undo browser journey
  and six component tests pass locally.
- The phone update journey now uses the current menu entry instead of a
  retired selector. Its viewport, navigation, focus, and occlusion assertions
  remain intact.
- Both phone recovery journeys now actually execute in each full-browser
  project instead of being skipped by their old focused-project-name gate.
  Their evidence identifies the actual Playwright engine, not a physical phone.
- Non-Nix WebKit launch options explicitly replace inherited Chromium options.
  The phone lane installs both engines because it contains WebKit projects.
- A same-scope SSE restart could invalidate a current foreground recovery
  owner, leaving the UI recovering after a successful canonical read.
  Stream restarts preserve that owner and its write fence; explicit connection
  changes and reset generations still invalidate obsolete owners. The
  previously failing freezer-drain/reload journey and 77 related unit tests
  pass locally without extending deadlines.
- An offline-wake fixture establishes a fresh acknowledged foreground cycle
  instead of expecting an expired startup notice to remain visible. Its
  original reconnect/claim assertions pass locally.
- Completed-history reads remain real API reads but are bounded to the
  fixture's date. This avoids deleting protected facility-wide history or
  assuming other tests never finalized a run.
- CSP API requests inherit the disposable CA through Node's startup trust
  setting; TLS verification stays enabled. The production-built desktop
  Chromium CSP journey passes locally.

Manual `baseline-repairs` dispatch selects eight existing focused lanes plus
two isolated manager-reload diagnostic jobs. Those two single-file jobs are
not full-browser coverage and cannot satisfy the full-inventory report guard.
Manual `visual-baselines` dispatch captures candidate images in both engines
on the pinned runner for review. It never runs by default or contributes a
full-browser coverage claim. Final cold/warm parity and duration calibration
are still pending.

### Follow-up to the focused baseline run

Run [47721254213](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47721254213)
passed reduced-motion checks, reached 30 passing phone cases, and exposed
additional baseline failures; it was not an accepted parity run.

- The public update fallback overlapped a sign-in input at short viewport
  heights. It now flows with the page at those heights; the narrow-landscape
  and keyboard-reduced phone cases both pass locally.
- The unavailable-scorer fixture was actually unconfigured, so the UI correctly
  withheld its score button. The isolated non-live configuration now targets
  a deliberately unreachable loopback provider and assigns the required
  manager role. The original safe-error and persistence journey passes locally.
- The PWA configuration now preserves inherited browser environment variables
  when native WebKit needs no special launch options.
- WebKit's CSP lane still rejected the test certificate after Node trusted it.
  A Linux GitHub Actions-only opt-in installs and removes the disposable public
  CA in the runner's system trust store. Certificate verification is not disabled.
- Reload-time native WebKit network-console diagnostics are retained separately
  only for exact known same-origin paths during document navigation. Each such
  read resource must subsequently pass a fresh credentialed browser JSON read;
  otherwise the test fails. POST-only telemetry is never replayed: it uses an
  explicitly configured authorized report/session read instead. Genuine
  JavaScript errors, Chromium errors, other origins,
  normal-operation diagnostics and HTTP failures retain their original checks.
- Sync fixtures now use complete canonical defaults where an exact no-op is
  required, and the fifth desktop latency sample has its actual final expected
  value. The stale-base fixture holds client HTTP reads as well as SSE until its
  real stale write is intercepted; server API-context checks remain live.

These changes still require native CI verification. Local Chromium uses a
different installed revision and is not a substitute for either pinned CI
Chromium or Playwright WebKit. Candidate visual references remain unaccepted.

Run [47726063770](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47726063770)
subsequently passed the phone, reduced-motion, Import Gold, CSP and isolated
Chromium manager-queue lanes. The manager lane completed all seven Chromium
journeys. The CSP lane passed both engines while retaining strict certificate
verification. This was still a failed diagnostic run, not a final parity run:
sync passed 71 cases with one failed timeout-fixture assertion, while PWA passed
119 with three manual-activation failures. The added WebKit manager probe used
GET against a POST-only telemetry endpoint; its authorized read counterpart
is now explicit instead of replaying the write or accepting a 404.

The next repair batch also addresses:

- Future SSE reconnects could bypass the latency fixture's deliberately delayed
  HTTP read. The fixture now holds both existing and future sync streams during
  its HTTP-only wake phase, keeping the original stale-display assertion.
- The visual WebKit trace showed 120 sync writes with identical canonical run
  values and changing edit stamps. Autosave now compares the same normalized
  representation used by persistence, rather than repeatedly saving equivalent
  raw form values. Existing blank-run protection and genuine-edit checks remain.
- Foregrounding the requesting tab and experimentally rechecking worker
  activation did not resolve the remaining PWA manual-handoff failures.
  The unsuccessful product change was removed; the original activation
  deadline and assertions remain. Further worker-state evidence is required.

### Duration calibration tooling

`artifacts/run-calculator/scripts/webkit-shard-calibration.mjs` prepares a
deterministic longest-processing-time assignment. It keeps serial files intact
and splits only the already parallel, independently seeded Mix Plan cases.
It rejects missing or duplicate identities, failures, skips, retries, mixed
versions, mixed revisions and results without the pinned CI platform provenance.
Only case identities, successful durations and public run provenance enter its
output; it does not copy raw report configuration or fixture data.

Recalibrate when the reviewed full-browser identity inventory changes
(including file or title changes), the Playwright/WebKit revision changes, or
the runner image, architecture, Node major, or worker policy changes. A
code-only test edit does not itself require recalibration; use routine timing
summaries to spot runtime drift. For a recalibration, dispatch
`suite: webkit-calibration`, require four successful full-inventory reports
from the same run and revision, then generate a candidate manifest with the
existing tool. The measured-selection validator checks the complete inventory
and installed Playwright version, and `check:e2e:ci-webkit-shards` must continue
to prove every case is selected exactly once. The current refreshed manifest
uses the successful warm-run reports linked above.

Run [47730409637](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47730409637)
passed all seven manager-queue journeys in **each** engine after the method-correct
read proof. The visual candidate run
[47730413193](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47730413193)
passed all three Chromium cases and WebKit's desktop and phone cases. WebKit
still failed the original Saved-fade assertion after the tablet portrait resize:
its trace contained 131 successful sync PUTs, with late requests changing only
edit/queue timestamps. This is not accepted visual parity; the remaining resize
write loop is being investigated without masking Saved or relaxing its checks.

The measured-selection consumer now shares the same manifest validation and
exact test-list arguments between execution, inventory verification and result
reporting. Its 38 orchestration/unit checks pass. A real Playwright discovery
probe also selected all 248 identities exactly once using four **synthetic**
duration-based lists. That checks selection mechanics only, not timing,
reliability or calibrated CI cost. The matrix still uses provisional weights.

The visual probe
[47731890575](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47731890575)
localized the loop: raw persisted values alternated only
`sauceStockInitialized: false/true`. A stale first sauce-stock claim returned
an older canonical snapshot **omitting** that false flag; the client incorrectly
used its local-only initialization branch for that server response. New
conflict/stale regression cases both failed before the fix. Server-claimed
omission now remains uninitialized, while genuinely unclaimed local application
still initializes its own register. All 119 focused auto-track, form, domain
and blank-template tests and the application type check pass.

The seven Chromium references were visually reviewed against two native CI
captures before acceptance. After the root fix, candidate run
[47733110673](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47733110673)
passed both baseline-candidate lanes; all seven WebKit references have now been
reviewed against the latest Chromium captures. The separate 122-case PWA suite
continues to expose five PWA and old-state failures. A new
`pwa-diagnostic` manual scope isolates the confirmed manual two-build journey
and captures bounded, read-only service-worker lifetime evidence; ordinary PWA
coverage continues to use the original uninstrumented worker.

Native run [47736429307](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47736429307)
confirmed that the installing worker's manual `SKIP_WAITING` message handler
left its own `waitUntil` promise pending until the 15-second activation timeout.
The worker recorded two `skipWaiting` calls, but only the install-time promise
settled; the message event remained alive while activation stayed in `installed`.
An experiment separated the message event from the pending promise and removed
the install-time automatic request, but neither change resolved the native
activation stall:
run [47738238154](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47738238154)
still had one failing phone-Chromium case. The unsupported product change was
reverted. A newer focused diagnostic
[run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47743880809)
confirmed that the install-time `skipWaiting()` promise settled, while the
manual message handler's `waitUntil(skipWaiting())` remained pending and the
new worker stayed installed. Removing that `waitUntil` did not activate the
worker in the next focused
[run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47744484437),
so the unproven handler change was reverted. The 248-case PWA journeys remain
unchanged; this manual two-build handoff issue is outside that inventory and
needs separate diagnosis.
The same run isolated the three affected cases to desktop Chromium, phone
Chromium and tablet-portrait Chromium. The next diagnostic scope selects just
those projects rather than spending CI time on twelve already-passing variants.

Native manager reload proof in run
[47736429500](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47736429500)
passed its Chromium lane but found that two WebKit tests report a same-origin
`/api/merged-away` read during reload. This is a real public GET route; manager
diagnostics now include it in their fresh-read proof instead of treating it as
an unexplained browser error. Its next run surfaced the same case for the public
`/api/run-templates` GET, which is now included as well. The follow-up
[manager diagnostic](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47740667610)
passed all seven journeys in Chromium and all seven in WebKit.

The same repair batch found two deterministic fixture races. The live-authority
case now re-pauses Dough tracking before its stale-snapshot comparison, so an
automatic timer tick cannot change the expected tray count mid-test. The latency
case now holds a retry behind the intentionally timed-out GET, so concurrent
foreground wake requests cannot return the newer value before the pending
recovery state is observed. Both updated scenarios pass locally in the desktop
Chromium project. The live-authority lane also now passes all eight native
projects in run
[47739946013](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47739946013).
That run later completed with the separate sync-recovery lane failing; it is
not an active check.

## Pre-fix hosted readiness snapshot

Readiness run
[52334839571](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/52334839571)
completed on 2026-12-28 against PR head `4842b78946e1e0470af0ab723bf13ea4eb454a44`
and base `9df9c1e79321838f70372147a9e8601606260fc5`. It is a baseline for the
failures that prompted the follow-up fixes, not evidence for those later commits.

- Workflow jobs: 93 total, 82 passed, 10 failed, one cancelled, none skipped.
- Nine browser lanes failed: Linux Chromium shards 1, 2, and 4; Windows Chromium
  shard 3; Windows WebKit shards 1 and 4; Windows focused schedule-save,
  sync-recovery, and recipe-picker. The tenth failure was the fail-closed
  readiness result. The separate Native Safari job was cancelled before runner
  assignment and produced no Safari evidence.
- The Linux PWA lane passed. Its browser cache restored successfully, but
  `playwright install --with-deps chromium webkit` took 35m42s while Ubuntu
  packages were fetched from `azure.archive.ubuntu.com`; the browser test step
  took 13m45s. This was slow system-dependency setup, not a browser-cache miss.
