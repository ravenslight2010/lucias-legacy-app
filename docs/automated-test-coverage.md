# Legacy automatic test coverage

## Correct repository and delivery

This document applies to **ravenslight2010/lucias-legacy-app**, the V1 React/Vite
calculator and Express API archive. Neither `Lucias-Production-Assisstant`
nor `Production-assistant-v3` is this application. Their tests and green checks
are not evidence for this repository. Do not copy their incompatible schemas,
selectors, or authentication fixtures into this app.

## One automatic result, full underlying coverage

[`readiness.yml`](../.github/workflows/readiness.yml) runs on every pull request,
every push to `main`, weekday schedules, and manual dispatch. It waits for all
13 required gates: workspace, security, browser, API load, lockfile, codegen,
PWA, mobile-browser/Safari, CodeQL, installer, actionlint, schema, and API coverage. The **Legacy
automated readiness result** check fails unless every required gate succeeds.
Missing, skipped, cancelled and unknown job results are **BLOCKED**, never PASS.
Failed jobs are FAIL.

All required results belong to the same workflow revision and run attempt;
there is no API polling, previous-commit green-status reuse, external service,
production credential, or self-hosted runner. Reusable workflows also support
manual dispatch for focused diagnosis. Triggering them separately does not
create a complete readiness result. Configure the named result as a required
branch-protection check separately; this PR does not change repository settings.

## Choosing and verifying a hosted run

Run local checks that are supported in the current environment. A test,
type-check, or build that runs and fails is a failure to investigate, not an
infrastructure limitation. If a required check cannot run because the local
environment lacks its operating system, disposable database service, browser
engine, or hosted-runner resources, use GitHub Actions
instead of weakening the check or claiming a substitute proves the same thing.

Use **Legacy automated readiness** (`.github/workflows/readiness.yml`) when the
complete repository result is needed. It checks the 13 required workflows
listed above for the same workflow revision and attempt, and it supports manual
dispatch.
Use the focused workflows for diagnosis:

- `CI` (`.github/workflows/ci.yml`) runs its normal Linux and Windows lanes when
  manually dispatched with the default `run_windows_installer_acceptance`
  input. Setting that boolean to true selects the real Windows installer
  acceptance lane instead of the normal checks.
- `Playwright` (`.github/workflows/playwright.yml`) accepts the `suite` input
  for a focused browser run.
- `Security and dependencies`
  (`.github/workflows/security.yml`) and `API load workload`
  (`.github/workflows/api-load-workload.yml`) can each be manually dispatched
  for their own checks.

A focused run is diagnostic evidence only; it does not produce the complete
readiness result. Before reporting a hosted check as verified, inspect its
completed status, workflow, event or PR, intended source revision, and run
attempt. For a push or manual dispatch, confirm the run's commit SHA matches the
intended revision. For a pull request, confirm the run belongs to that PR and
tests its current head; GitHub may label the run with a merge commit SHA rather
than the PR head SHA. Do not reuse a success from an earlier revision or attempt.
Uncommitted changes or changes not present on the remote have not been tested by
Actions.

Report a check as unverified if it failed, is still running, was cancelled, was
skipped at the workflow/job level, targets another revision, or cannot be
inspected. If repository permissions or GitHub access prevent triggering or
inspecting a run, report the blocker and the repository-owner action needed to
provide access or share the matching completed result. Do not claim a workflow
ran when it was not triggered. Successful aggregate status also does not mean
every individual test ran; inspect retained reports and preserve the
environment-dependent and private-fixture limits below.

Readiness keeps one active run per ref. A newer commit on the same pull request
ref cancels its superseded run; that cancellation is not a test result for the
newer commit. Only the completed run for the current PR head or main revision
counts as evidence.

## Coverage map

The complete V1/V2 source-file comparison and newly adapted planning scenarios
are documented in [V1/V2 test transfer](testing/v1-v2-test-transfer.md).
It distinguishes existing native coverage from incompatible tests rather
than treating copied filenames as passing evidence.
The [individual missing-V1 review](testing/v1-missing-test-review.md) corrects
the initial 43-file classification using the archive's actual upstream
baseline, including restored shared-builder and tooling tests.

| Area | Existing suites retained / new coverage | GitHub workflow |
| --- | --- | --- |
| Build and source identity | API/web production builds, identity tests, workspace declaration/type checks | `ci.yml` |
| Shared domain logic | Every shared package with a test command, live calculation, inventory, matching and aliases | `ci.yml` |
| Importers | Available synthetic spec, dough/sauce, cheese, premix, shipping, schedule and reconciliation unit tests; API/import persistence tests | `ci.yml` |
| Import review and application | Audited import review/dialogs, authority checks and ordinary importer browser specs | `playwright.yml` |
| Import Gold, run insights, and incident review | Synthetic opt-in Gold capture and approvals, responsive retention screens, advisory run suggestions, and incident/field-evidence review | Dedicated Chromium/WebKit lanes in `playwright.yml` |
| Database and auth | Disposable PostgreSQL API integration tests, role boundaries, session/security tests | `ci.yml` |
| Sync and data loss | Dedicated server convergence tests plus browser recovery, lifecycle and authority lanes | Both CI and Playwright |
| Browser engines | Full 243-case Chromium and Playwright WebKit contracts on Linux and Windows; focused authenticated WebKit journeys; Firefox desktop/narrow lifecycle and reconnect journeys | `playwright.yml` |
| Cold browser setup | Uncached Chromium/WebKit installation and launch smoke on browser-toolchain changes, weekday schedules, or manual dispatch; the job summary states when it is intentionally not run | `playwright.yml` |
| Responsive/accessibility | Phone/tablet emulation, keyboard/axe, calendar, reduced-motion, recipe-picker and related browser tests | `playwright.yml` |
| PWA and mobile web | Offline/update/account handoff, iPhone-like WebKit and Pixel-like Chromium emulation, including the macOS WebKit handoff; no physical-device checks | `playwright.yml`, `pwa-checks.yml` |
| Branded browser evidence | Separate Google Chrome Stable channel report; native macOS Safari WebDriver version and runner identity | `playwright.yml`, `mobile-platforms.yml` |
| Security | Credential-pattern tests/scan, dependency audit/review, extended CodeQL, production CSP browser checks | `security.yml`, Playwright |
| Portable behavior | Linux database-backed full workspace and Windows portable units/build/type checks | `ci.yml` |
| Gate integrity | **New** missing/cancelled/failed/malformed-result regression tests, safe reporting and orchestrator wiring guards | `pnpm test:readiness`, final summary |
| Bounded load/contention | **New automatic execution** of the existing five synthetic API workload regressions in a private temporary PostgreSQL cluster; retain only synthetic metrics | `ci.yml` Linux |
| Earlier transfer closure | **New** six-width station/control audit, keyboard focus restoration, canonical peer reconnect, focused uncaught-error guard, retained-artifact and filtered-output tests | Chromium transfer, WebKit and Firefox lanes; security and Linux tests |
| Transfer traceability | **New** source-pinned per-declaration dispositions and executable evidence validation, including mutation tests | `pnpm test:transfer-audit`, both workspace lanes |

Tests already present in the archive are retained rather than replaced by the
smaller set written for the unrelated application. The new Firefox lane reuses
the real authenticated lifecycle/reconnect/report tests rather than mocking
those app behaviors. Narrow Firefox is responsive desktop-engine emulation,
not a claim of physical Firefox Android support.

Import Gold browser tests keep real-source capture disabled. The local evaluator
points to an unavailable loopback port, so the assigned scoring test verifies
safe failure without contacting an external provider. The provider-success test
remains explicitly skipped unless a separately approved private evaluator is
configured; source-bound capture also remains skipped until the UI can select a
verified approval tied to the reviewed input. Neither skip is evidence that a
real provider or capture integration passed.

The phone and reduced-motion mixed-engine configs also stop passing the
Chromium executable to WebKit through their global launch options. Regression
guards keep those executable overrides engine-specific. Previously the hosted
WebKit jobs could actually try to launch Chromium as WebKit and fail before
the intended tests ran.

The Windows browser matrix runs the full 243-case Chromium and WebKit suites,
plus the designated focused Firefox desktop/narrow lifecycle and reconnect
lanes, against an isolated local PostgreSQL cluster.
Google Chrome Stable stays in its own Linux-only channel lane. Native Safari
runs on macOS through Apple's WebDriver; Playwright WebKit is reported separately
and is not called Safari. The single macOS PWA offline-handoff lane runs
Playwright WebKit on macOS 15 Intel, separate from native Safari.
The system-CA CSP lane stays Linux-only because it installs a disposable
certificate in Ubuntu's trust store.
Windows repeats the shared regression matrix on a second hosted operating
system, adding runner minutes instead of replacing Linux coverage. The focused
Chrome and Safari checks validate browser identity without duplicating every
full suite; no paid or physical-device provider is required.
The clean, uncached browser-install smoke is separate from the full regression
matrix. It runs when browser-toolchain files change, on scheduled checks, or
when manually dispatched. Skipping that extra setup smoke does not skip or gate
the required Chromium/WebKit regression shards on pull requests or main pushes;
the browser-selection job records the reason.

The CSP harness also explicitly trusts its generated disposable certificate
authority in Playwright's Node workers and, for the opted-in Linux Actions
job, the ephemeral runner's system trust store used by native WebKit. It keeps
HTTPS validation enabled. No production CA, key, server or trust setting is
changed.

## Earlier additions compared individually

See [the generated earlier-transfer audit](testing/earlier-transfer-audit.md)
and its JSON companion. The comparison covers 82 added or modified test
declaration sites between the pinned pre-transfer and final source revisions;
unchanged tests in the unrelated app are not presented as newly transferred.
Every row names its actual legacy evidence or explains why the exact
architecture-specific test cannot apply.

Important differences:

- V1 intentionally retains offline edits. The other app's “all write controls
  disabled and no queued writes” rule is not V1's contract. The compatible
  port verifies that reconnect adopts a peer's canonical value, does not let
  stale autosave overwrite it, and preserves it on reload.
- V1's real manager dialog is Settings, not the other app's Add team member
  dialog. The port checks forward/reverse keyboard containment, Escape and
  restored opener focus on that actual dialog.
- All six station tabs are checked at 320/360/390/768/1024/1440 px, with axe name
  checks and document-level overflow assertions. Other-app-only standalone
  pages are not invented in V1.
- Uncaught page errors fail the shared release-smoke module's lifecycle,
  reconnect, report and transfer cases. This is not claimed as an automatic
  change to every historical spec.
- The tested output filter is wired into Linux core test suites and browser
  jobs; it preserves nonzero exits and filters both output
  streams. It masks long opaque IDs as well as token-like values and known
  synthetic fixture credentials. It is a best-effort log safeguard, not a
  guarantee that browser artifacts contain no data. No workspace secrets are
  enumerated or read by the filter.

The new assertions exposed two unnamed icon-only Run controls at narrow
widths and missing Settings opener-focus restoration. The same PR fixes those
specific accessibility defects rather than excluding the failing assertions.

## What PASS does and does not mean

PASS means all thirteen required gates listed above succeeded for the tested
revision. The readiness workflow and
[`automated-readiness.mjs`](../scripts/src/automated-readiness.mjs) define the
authoritative gate list. Full Chromium and WebKit shards also verify that every
assigned case was attempted and that no case was skipped; their summaries
expose passed, skipped, flaky, failed, and runner-error counts.

- Re-import regression cases use deterministic synthetic workbooks. Optional
  private-corpus qualification remains outside automated regression coverage.
- Responsive mobile, touch, sync, lifecycle, and PWA behavior runs in browser
  emulation. Physical Android/iOS and native operating-system behavior are not
  claimed as verified.
The readiness summary points to CI and browser job summaries, which list
suite-level skipped-test counts and reasons. Missing test reports are reported
as unavailable, not as zero skips. Aggregate workflow status cannot certify
that every individual test executed, and skipped tests are not passing
evidence.

The workspace summaries classify known private-workbook, source-library,
opt-in workbook-audit and omitted Docker/Caddy cases. Browser shard summaries
include skipped counts and Playwright skip annotations; any skipped assigned
case still makes full-shard coverage incomplete. The macOS WebKit PWA summary
also reports skipped counts and annotations, identifying a skipped case when
the test did not provide one. There are no physical-device checks; phone
coverage is browser emulation only. Failures to run required jobs or tests
remain workflow failures;
these reporting steps do not change the readiness gate.
- No automatic or manual test requires a physical Android/iOS device endpoint.
  Native macOS Safari is a desktop browser check, not physical iPhone/iPad
  evidence or a native mobile app build.
- The Docker/Caddy deployment harness and optional mockup sandbox require files
  intentionally omitted from the archive.
- Browser emulation is not physical-device evidence. Axe and keyboard checks
  are not a full WCAG audit.
- CI is not sustained production load testing, a production data audit,
  backup/recovery qualification, or release approval.
- Existing failing tests remain failures. This gate does not skip, retry away,
  auto-rebaseline or change assertions to create a green result.

## Skips and focused-lane assignments

The only remaining test-level skip gates in browser/importer `.spec.ts` and
`.test.ts` files have these classifications:

| Source gate | Why the selection exists | Automated assignment |
| --- | --- | --- |
| `e2e/home-opening-measurement.spec.ts` | This timing measurement supports Chromium desktop and phone projects only. | `home-opening` selects `desktop-chromium` and `phone-chromium`, so neither selected project skips it. |
| `e2e/run-live-status-recovery.spec.ts` | The scenario runs in phone-sized Chromium emulation and the full browser projects. | Full Chromium and WebKit; isolated phone recovery config. |
| `e2e/run-startup-slow-network.spec.ts` | One reload case is desktop WebKit-specific. | `focused-startup-reload` selects only `desktop-webkit` and greps for that case. |
| `e2e/task3494-audited-import.spec.ts` | This authenticated importer journey is a single-engine regression. | `audited-import` selects Chromium. |
| `e2e/import-gold-apply.spec.ts` | The private evaluator needs a separately approved endpoint; real-source capture needs an approval bound to the reviewed input. | Unavailable local scoring and ordinary no-capture imports run in dedicated lanes; neither skipped path counts as a pass. |
| `src/workbookPreparationAudit.test.ts` | This opt-in qualification depends on a private workbook corpus, not deterministic regression behavior. | Deliberately outside automated regression; related import behavior runs with synthetic fixtures. |

Cases marked `@focused-only` have dedicated CI assignments:

| Lane | Coverage |
| --- | --- |
| `focused-schedule-save` | Schedule save/reload in Chromium and WebKit |
| `focused-multi-device` | Multi-device convergence in Chromium browser contexts |
| `focused-wake-retry` | Screen-off wake/retry recovery in Chromium emulation |
| `phone-touch-emulation` | Phone-layout and touch behavior in Chromium/WebKit emulation |
| `focused-startup-reload` | Delayed optional-panel reload in desktop WebKit |

`scripts/src/browser-skip-inventory.test.mjs` locks the remaining skip counts
and these lane assignments. CI fails when a skip gate is added, removed, moved,
or a required focused lane is absent without updating the inventory. The full
browser shards independently fail when a case is skipped, never attempted,
missing from the result report, or accompanied by a runner error.

Other full-suite exclusions are deliberate lane splits:

| Full-suite exclusion | Automated lane or boundary |
| --- | --- |
| Focused phone/layout and `@focused-only` cases | Phone emulation, schedule-save, multi-device, and wake-retry lanes |
| Delayed Sauce-chunk reload case | `focused-startup-reload` desktop WebKit lane |
| PWA handoff cases | PWA browser-emulation lane; three reviewed sentinels also remain in the full contract |
| Audited importer, history archive, authority, calendar, CSP, reduced motion, WebKit smoke/HTTPS, recipe picker, and Home-opening harnesses | Their corresponding `audited-import`, full CI, authority, calendar, `csp-security`, reduced-motion, `webkit`/PWA, recipe-picker, and Home-opening lanes |
| Docker/Caddy packaging harness | Optional packaging harness; its required Docker/Caddy source assets are omitted from this archive, so it is not a retained V1 product regression |

The bounded compatibility projects omit the failed-sync-recovery case from
their WebKit viewport repetitions because the dedicated WebKit lane runs it.
The management-performance desktop project omits only the slow-network tagged
case; the full Chromium inventory runs that case. Database cleanup hooks that
return when no database is configured do not silently skip tests: authenticated
fixtures fail explicitly when their required disposable database or base URL
is absent.

## Maintaining coverage

For any behavior change, update the closest library/API/browser regression in
the same PR. Prefer one source-of-truth test; add a browser case only for a real
UI, navigation, persistence or engine boundary. New focused configs must be
connected to GitHub or documented as environment-dependent; adding a config
alone is not automatic coverage. Update this table and the workflow contract
tests when changing required gates. Do not raise timeouts, hide failing tests,
replace private expectations with parser output, or accept image baselines
without review simply to make checks pass.

Quick local gate verification:

```sh
pnpm test:readiness
```

The full run remains GitHub-hosted: each Linux database job owns its disposable
PostgreSQL service. Never point destructive browser/API fixtures at a live
database.
