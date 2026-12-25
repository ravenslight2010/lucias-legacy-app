# Legacy automatic test coverage

## Correct repository and delivery

This document applies to **ravenslight2010/lucias-legacy-app**, the V1 React/Vite
calculator and Express API archive. Neither `Lucias-Production-Assisstant`
nor `Production-assistant-v3` is this application. Their tests and green checks
are not evidence for this repository. Do not copy their incompatible schemas,
selectors, or authentication fixtures into this app.

## One automatic result, full underlying coverage

`readiness.yml` runs on every pull request, every push to `main`, weekday
schedules, and manual dispatch. It calls five reusable workflows and waits for
all of them. The **Legacy automated readiness result** check fails unless every
required workflow succeeds. Missing, skipped, cancelled and unknown job results
are **BLOCKED**, never PASS. Failed jobs are FAIL.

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
engine, physical-device endpoint, or hosted-runner resources, use GitHub Actions
instead of weakening the check or claiming a substitute proves the same thing.

Use **Legacy automated readiness** (`.github/workflows/readiness.yml`) when the
complete repository result is needed. Its summary covers CI, security, browser,
mobile-web, and API-load workflows for the same workflow revision and attempt.
It also supports manual dispatch.
Use the focused workflows for diagnosis:

- `CI` (`.github/workflows/ci.yml`) runs its normal Linux and Windows lanes when
  manually dispatched with the default `run_windows_installer_acceptance`
  input. Setting that boolean to true selects the real Windows installer
  acceptance lane instead of the normal checks.
- `Playwright` (`.github/workflows/playwright.yml`) accepts the `suite` input
  for a focused browser run.
- `Security and dependencies`
  (`.github/workflows/security.yml`), `Mobile browser coverage`
  (`.github/workflows/mobile-platforms.yml`), and `API load workload`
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
| Database and auth | Disposable PostgreSQL API integration tests, role boundaries, session/security tests | `ci.yml` |
| Sync and data loss | Dedicated server convergence tests plus browser recovery, lifecycle and authority lanes | Both CI and Playwright |
| Browser engines | Full Chromium shards; focused authenticated WebKit journeys; **new Firefox desktop/narrow lifecycle and reconnect journeys** | `playwright.yml` |
| Responsive/accessibility | Existing phone, tablet, keyboard/axe, calendar, reduced-motion, recipe-picker and related browser tests | `playwright.yml` |
| PWA and mobile web | Offline/update/account handoff and macOS WebKit PWA emulation | Playwright and `mobile-platforms.yml` |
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

The phone and reduced-motion mixed-engine configs also stop passing the
Chromium executable to WebKit through their global launch options. Regression
guards keep those executable overrides engine-specific. Previously the hosted
WebKit jobs could actually try to launch Chromium as WebKit and fail before
the intended tests ran.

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
- The tested output filter is wired into Linux core test suites, browser jobs
  and macOS PWA jobs; it preserves nonzero exits and filters both output
  streams. It masks long opaque IDs as well as token-like values and known
  synthetic fixture credentials. It is a best-effort log safeguard, not a
  guarantee that browser artifacts contain no data. No workspace secrets are
  enumerated or read by the filter.

The new assertions exposed two unnamed icon-only Run controls at narrow
widths and missing Settings opener-focus restoration. The same PR fixes those
specific accessibility defects rather than excluding the failing assertions.

## What PASS does and does not mean

PASS means the configured automatic jobs succeeded. Some private-fixture or
environment-dependent cases intentionally report skipped in their own test
reports. The readiness summary points to the CI, browser and mobile job
summaries, which list suite-level skipped-test counts and reasons. Missing test
reports are reported as unavailable, not as zero skips. Aggregate workflow
status cannot certify that every individual test executed, and skipped tests
are not passing evidence.

The workspace summaries classify known private-workbook, source-library,
opt-in workbook-audit and omitted Docker/Caddy cases. Browser shard summaries
include skipped counts and Playwright skip annotations; any skipped assigned
case still makes full-shard coverage incomplete. The macOS WebKit PWA summary
reports its skipped count and annotations, and identifies a skipped case when
the test did not provide an annotation. Physical-device checks are opt-in:
when their endpoints or isolated test URL are missing, the step says `NOT RUN`
with the missing requirement instead of treating the unavailable check as a
test pass. Failures to run required jobs or tests remain workflow failures;
these reporting steps do not change the readiness gate.

- Private source workbooks/corpus are not in this public archive; available
  synthetic and regression fixtures still run. Never publish private customer
  workbooks merely to make CI green.
- Physical Android/iOS tests require isolated device endpoints and explicit
  manual dispatch. They are not required by the automatic result.
- The Docker/Caddy deployment harness and optional mockup sandbox require files
  intentionally omitted from the archive.
- Browser emulation is not physical-device evidence. Axe and keyboard checks
  are not a full WCAG audit.
- CI is not sustained production load testing, a production data audit,
  backup/recovery qualification, or release approval.
- Existing failing tests remain failures. This gate does not skip, retry away,
  auto-rebaseline or change assertions to create a green result.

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
