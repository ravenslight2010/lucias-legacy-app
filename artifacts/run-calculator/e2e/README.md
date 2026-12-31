# Browser test isolation

This V1 archive does not include a separate `docs/test-release-matrix.md`.
Use this README's suite table, safety rules, and scenario-specific commands for
the current browser-test guidance.
For skip classifications, focused-lane assignments, and readiness boundaries,
see [Automated V1 test coverage](../../../docs/automated-test-coverage.md).

## Automatic browser platforms

Pull requests and pushes to `main` run the fail-closed readiness workflow. The
full four-shard Playwright Chromium and WebKit suites cover Linux and Windows.
Focused Firefox desktop and narrow-screen lifecycle/reconnect lanes run on both
operating systems. Branded Google Chrome runs separately on Linux; macOS runs
the WebKit PWA-emulation suite and a native Safari WebDriver smoke. Playwright
WebKit is not Safari, and no physical Android/iOS device endpoint or native
mobile app is part of automatic coverage.

The disposable system-CA CSP test is Linux-only because it installs a temporary
certificate in Ubuntu's trust store. The lane remains required in readiness.

## Suite boundaries

| Suite/config | Classification | Database behavior |
| --- | --- | --- |
| `playwright.config.ts` | destructive/live-day | `global-setup.ts` deletes today’s `daily_sync` row once; `screen-off-wake.spec.ts` repeats that reset before each test |
| `playwright.release-debug.config.ts` | destructive/live-day, local debug only | reuses the release lane's local API/web servers and `global-setup.ts`, but writes only debug artifacts and never release evidence |
| `playwright.phone.config.ts` | isolated account, non-destructive | no global setup; each account name is unique and created accounts are removed in `afterAll` |
| `playwright.ai-outage-phone.config.ts` | isolated manager account, non-destructive | runs the AI outage reviewability journey in Pixel 5 Chromium emulation; no global setup; the account is removed in `afterAll` |
| `playwright.a11y.config.ts` | isolated sandbox, non-destructive | no global setup; axe scans public and sandbox-authenticated screens without deleting live-day data |
| `playwright.visual.config.ts` | isolated account, non-destructive | no global setup; the visual suite creates unique accounts and removes them in `afterAll` |
| `playwright.management-performance.config.ts` | isolated account, non-destructive | authenticated startup and deferred staff-management budgets; created accounts are removed in `afterAll` |
| `playwright.dough-correction.config.ts` | isolated manager account, non-destructive | responsive Dough correction, temporary pause, and resume; the spec owns today's sync-row cleanup and removes the account in `afterAll` |
| `playwright.multi-device.config.ts` | isolated accounts, disposable database, destructive/live-day | no global setup; clears only today's disposable `daily_sync` row before each test, removes created accounts after the suite, and starts local API/web servers in CI |
| `playwright.recipe-refresh.config.ts` | isolated manager account, disposable database | 390×844 linked-recipe refresh and Start snapshot boundary; owns unique recipe/profile/sync/account/role fixtures and removes them in `afterAll` |
| `playwright.pwa.config.ts` | read-only filesystem fixture | builds two temporary sites, serves them on a temporary localhost port, and removes the directory and server in `finally` |
| `playwright.pwa-morning.config.ts` | isolated account, disposable database | tablet-sized stale-day → one sign-in → mount-time rollover smoke; attaches request and browser-log evidence |
| `playwright.smoke.config.ts` | cross-device release signal | runs the compact sign-in → start/pause/resume → reload → one failed sync pull → online recovery journey at desktop and phone sizes |
| `playwright.webkit.config.ts` | bounded cross-browser release signal | runs only `release-webkit-smoke.spec.ts` in Desktop Safari/WebKit: authentication/current-run lifecycle, failed sync pull recovery, and manager report preview; retains revision-bound JSON evidence |
| `playwright.webkit-ci.config.ts` | full-browser Playwright WebKit coverage | runs the current 243-case CI inventory, with independent four-shard assignments, database services, HTML/JSON reports, and failure artifacts |
| `playwright.chrome-ci.config.ts` | branded Google Chrome browser check | records Chrome Stable version and runner identity separately from bundled Playwright Chromium |
| `playwright.import-gold.config.ts` | safe Import Gold local-scoring failure | keeps real-source capture off and points local scoring at an unavailable loopback endpoint |
| `playwright.import-gold-ordinary.config.ts` | ordinary importer regression | verifies the same synthetic workbook path with Import Gold explicitly disabled |
| `playwright.import-gold-approvals.config.ts` | Gold Lab approval lifecycle | runs manager approval, role, persistence, and responsive checks in Chromium and WebKit |
| `playwright.import-gold-lab.config.ts` | Gold Lab responsive and retention flows | runs the complete retention/cleanup panel suite at desktop, phone, and tablet sizes in Chromium and WebKit |
| `playwright.feature-review.config.ts` | operational feature regressions | runs run-insights and AI-outage reviewability in Chromium and WebKit |

The phone and PWA configs intentionally do not extend the main config. This
prevents destructive live-day setup from being inherited by independent layout
and service-worker checks.

Run the tablet-sized PWA morning-login smoke with an approved disposable
database:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:pwa-morning
```

The smoke captures the single sign-in, authenticated Home result, relevant
auth/sync responses, and browser errors in
`pwa-morning-login-evidence.json`. PWA and WebKit coverage uses browser
emulation. A separate macOS job verifies native Safari; neither check claims
physical iPhone/iPad behavior or native mobile application coverage.

## Database safety

Any fixture that deletes or resets live-day data must call the shared safety
guard. It only permits:

- a local PostgreSQL host;
- a database whose name contains an explicit `e2e`, `test`, or `tmp` marker; or
- the two explicit approved-mode variables:
  `E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1`.

`REPLIT_DEV_DOMAIN` is not a database safety signal. Never point these tests at
production or a shared operational database. A rejected run fails before a
connection or delete is attempted.

Authorized browser fixtures must also use `PLAYWRIGHT_API_BASE_URL` pointing to
the local API process started with the isolated `DATABASE_URL`. Do not fall back
to `PLAYWRIGHT_BASE_URL` or `REPLIT_DEV_DOMAIN` for fixture signup: those can
target a remote database that the local cleanup cannot reach.

## Test data lifecycle

Browser-created users are unique per test and are tracked for cleanup. Tests
that verify reload or a fresh browser session keep their account until the
suite finishes; cleanup happens afterward. Server-created profiles, mixes, and
suggestions are removed by the owning suite using their unique IDs/names.
PWA fixture directories and HTTP servers are always closed in `finally`.

## Supported commands and order

Run the independent suites in either order; they do not share Playwright
global setup:

```sh
pnpm --filter @workspace/run-calculator run test:pwa-handoff
pnpm --filter @workspace/run-calculator run test:e2e:phone
pnpm --filter @workspace/run-calculator run test:e2e:ai-outage:phone
pnpm --filter @workspace/run-calculator run test:e2e:a11y
```

Run the authenticated startup budget guard separately from the destructive
main config:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:management-performance
```

Run the isolated manager Dough correction/resume regression with a disposable or
explicitly approved test database:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:dough-correction
```

Run the linked-recipe refresh and Start-freeze regression with the same safety
boundary. Unlike the general approved-mode suites, this command also requires
the database name itself to contain an explicit disposable marker. Local and
CI runs should set `DATABASE_URL` to the same kind of dedicated target (for
example, a database named `recipe_refresh_e2e`) and then invoke this command:

```sh
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/recipe_refresh_e2e \
  pnpm --filter @workspace/run-calculator run test:e2e:recipe-refresh
```

The package command supplies the approved test-mode flags automatically. The
Playwright config still fails closed unless the database identity is explicitly
disposable, and the existing advisory lock plus fixture cleanup remain active.

Check browser-spec syntax without starting Playwright or connecting to a
database. With no path, the command checks every Playwright-matched
`e2e/**/*.spec.ts` file:

```sh
pnpm --filter @workspace/run-calculator run check:e2e:syntax
```

To check one spec, pass its path after `--`:

```sh
pnpm --filter @workspace/run-calculator run check:e2e:syntax -- \
  e2e/recipe-refresh-start-freeze.spec.ts
```

Syntax failures keep the same concise `file:line:column` format used by the
recipe-refresh preflight.

Run the recurring cross-device smoke matrix before release checks. It is a
small lifecycle signal, not a replacement for the focused wake, timer, mobile
layout, or failed-write suites:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:smoke
```

Run the two-browser sleep/offline/wake/reset convergence matrix with the same
disposable-database boundary:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:sync-convergence
```

This matrix verifies deletion tombstones, reload persistence, reset epochs,
client-date-scoped reads, and conditional unchanged responses in both desktop
and phone-sized Chromium contexts.

Run the isolated first-daily-baseline reconnect check across Chromium and WebKit
at desktop and phone sizes:

```sh
pnpm --filter @workspace/run-calculator run test:e2e:sync-baseline
```

It covers stale local state against a populated server baseline, an explicit
empty baseline, and an EventSource interruption followed by reconnect. The
runner creates a disposable PostgreSQL database, verifies persisted server
state through authenticated API reads, and attaches local-state and
outgoing-write evidence to each browser result.

Verification on 2026-10-30: all 12 scenarios passed across desktop Chromium,
phone Chromium, desktop WebKit, and phone WebKit emulation. The populated and
interrupted cases require an actual app-issued recovery write and inspect the
adopted local state before that request is allowed through. Tablet emulation:
**not run**. No shared development or production data was used, and this does
not constitute production verification.

Run the bounded WebKit release smoke with an approved disposable database:

```sh
# CI runs the equivalent `playwright install --with-deps webkit` step before
# the release gates. For a local runner, install the WebKit browser first.
# Replit's Nix runtime libraries are detected by the WebKit config:
pnpm --filter @workspace/run-calculator exec playwright install webkit

E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:webkit
```

Run one case from the full CI WebKit inventory locally. The command creates a
temporary PostgreSQL cluster and database, applies the schema, and points the
API server and browser fixtures at that database. It stops the cluster and
removes its temporary files when the run exits. Install WebKit and its native
system dependencies once:

```sh
pnpm --filter @workspace/run-calculator exec playwright install --with-deps webkit
```

Select a single spec and case:

```sh
pnpm --filter @workspace/run-calculator run test:e2e:webkit-ci:local -- \
  e2e/screen-off-wake.spec.ts \
  --grep "A. running run: counter jumps by full 50-case delta in one wake tick"
```

The local command uses the `playwright.webkit-ci.config.ts` native WebKit
project, starts local API and web servers, and sets `DATABASE_URL` and
`PLAYWRIGHT_API_BASE_URL` from the same newly-created local cluster. It accepts
exactly one existing spec and one non-empty `--grep` case pattern to prevent
accidentally starting the full inventory. It does not read or use an existing
`DATABASE_URL`, shared development database, or production database.
Focused-run evidence is kept separate from CI output: test attachments and
results go to `test-results/local-webkit-focused/`, the HTML report goes to
`playwright-report/local-webkit-focused/`, and the JSON report goes to
`playwright-report/local-webkit-focused-results.json`. Full CI WebKit runs
continue using `test-results/ci-webkit/` and `playwright-report/ci-webkit/`.

Verification on 2026-12-21: the documented runner created and migrated a
disposable local PostgreSQL 16.10 database, and the selected wake case passed
(`1 passed`). The host was Replit Nix on Linux x86_64 with Node 26.15.0; the
browser was Playwright 1.65.2 using its native Linux WebKit/WPE 2.55.0 runtime
in headless mode. The case simulated document visibility and clock changes in
the browser; it did not test physical screen suspension, iPhone/iPad Safari, or
a physical device.

This native WebKit command is supported on a Linux host where Playwright can
install its browser dependencies. In the current Replit Nix workspace, the
Nix launcher now selects Mesa's EGL vendor config from the same runtime data
directories, which resolved the page-start failure seen during verification.
A browser-launch check alone is not a passing application test.
On other Nix containers, an unavailable EGL platform may
still prevent launch even after the browser and shared libraries are installed.
A passing Playwright WebKit run is browser-engine evidence, not native Safari
or physical iPhone/iPad testing.

Run the focused Playwright WebKit recipe-picker journey across desktop, phone,
tablet portrait, and tablet landscape:

```sh
pnpm --filter @workspace/run-calculator run test:e2e:recipe-picker:webkit
```

The command creates a fresh disposable local PostgreSQL database and starts local
API/web servers through the existing isolated-browser runner. It requires the
local PostgreSQL runtime; it does not use the configured application database.
The spec also requires an explicitly disposable database name if invoked directly.

This isolated journey exercises the shared IngredientSelect and TypeDropdown
through Setup Profiles and live Setup, including selection, add/clear behavior,
accessible labels, and touch-dialog focus restoration. The four projects use
Playwright WebKit with desktop, phone, and tablet device emulation. They do not
verify native Safari or physical iOS behavior. The native Safari check runs
separately on macOS.

Run the isolated Schedule access, nested-picker, and save/reload journeys across desktop,
phone, and both tablet orientations in Chromium and WebKit:

```sh
pnpm --filter @workspace/run-calculator run test:e2e:schedule-dialog-layering
```

The picker test creates and removes manager/restricted accounts and two temporary
brand profiles in a disposable database. Touch-emulated layouts select nested
Schedule options by pointer and keyboard; desktop checks native-select input.
The browser matrix uses Chromium and WebKit emulation only.

The separate save/reload journey chooses a future date and brand, enters a case
count, and saves through Schedule. It confirms the canonical server record, then
reloads Home and reopens that day's editor to check the date, brand, and cases.
Its `@focused-only` tag keeps this matrix-owned regression out of the fixed
full-browser case inventory. Cleanup removes its planned-day row and profile
and restores the original brand list before removing the temporary account.

WebKit is intentionally not included by `playwright.config.ts` and does not
inherit `global-setup.ts`. It is a release signal for the highest-risk
cross-browser journeys, not a duplicate of every Chromium test. The standard
reporter writes `release-evidence/browser-smoke/webkit-result.json` (or the path
supplied by `PLAYWRIGHT_RELEASE_SMOKE_EVIDENCE_PATH`) with the revision,
environment, per-test status, and failure classification. Full release also
runs only `phone-webkit` and `tablet-webkit` from the compatibility config and
retains their evidence separately at
`browser-compatibility/webkit-result.json`; Chromium projects in that config
are excluded. Compatibility runs write evidence only when the release harness
supplies an evidence path.

The GitHub Actions release jobs install the WebKit browser and its Linux
runtime dependencies with Playwright's `--with-deps` option before running any
release gates. This provisions libraries required by the WebKit bundle,
including libatomic, libstdc++, libGLESv2, and libx264, without weakening or
removing the cross-browser coverage.

The smoke config uses the same disposable-database safety guard as the
destructive browser suite. It runs one test in each project: Desktop Chrome
and a 390×844 phone-sized Chromium layout. The test creates and removes its
own account, and clears only today's disposable live-day row before each
project run.

Run destructive browser coverage in a fresh disposable PostgreSQL database:

```sh
bash scripts/src/run-isolated-browser-suite.sh \
  --playwright-config=playwright.config.ts
```

The main suite uses one worker to keep its factory-wide live-day reset
deterministic. A failed test may leave its own temporary server data behind;
rerun the suite only after confirming the disposable database boundary. The
global reset removes today’s live-day row before the next run, while per-suite
cleanup removes tracked accounts and entity fixtures.

The main config enumerates the case count declared by
[`full-browser-case-contract.mts`](../../../scripts/src/full-browser-case-contract.mts)
and retains
`release-evidence/browser-full/FINAL-REPORT.md` after a real full-suite run.
The report includes the revision, completion counts, total duration, and
per-file test-result durations. Discovery (`--list`) and focused runs do not
overwrite a retained full-suite report. The release checker supplies the
revision-bound output path and verifies the report before accepting `GO`.

GitHub Actions runs the complete reviewed inventory in both Chromium and
Playwright WebKit, split into four shards per engine. The two engines use the
same versioned Playwright browser cache only for immutable browser downloads
matching the lockfile; each lane still runs Playwright's installer to validate
cached browser revisions and install anything missing. Every shard has its own
disposable PostgreSQL service and retains test results, HTML/JSON reports,
failure context, and screenshots. Raw Playwright traces are not uploaded from
GitHub Actions lanes because they can contain authenticated session cookies;
local debug runs can still retain traces.

The `check:e2e:ci-shards` and `check:e2e:ci-webkit-shards` commands compare
discovery with the owner-reviewed case identities and verify that every case is
assigned exactly once across its engine's four shards. CI job summaries report
per-shard outcomes, wall time, summed test-attempt time, and whether browser
setup used a cold cache, a compatible restored cache, or an exact warm hit.
These are Playwright WebKit results, not physical iPhone or iPad Safari
validation, and do not claim native iOS behavior. The current Chromium and
Playwright WebKit contracts each contain 243 identities. The exact-once
inventory checks and checked-in WebKit timing manifest are validated against
that current inventory. The earlier 241-case calibration at
[run 50451600724](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/50451600724)
and the previous 251-case calibration are historical evidence only; their case
counts and shard timings do not describe the current contract. Current
assignments, hosted outcomes, and accepted timing evidence are recorded in
[`docs/full-webkit-ci-evidence.md`](../../../docs/full-webkit-ci-evidence.md).
The measured-selection path validates its manifest against the installed
Playwright version and complete reviewed inventory, recomputes its duration
balancing, and passes exact test lists to execution, inventory checks, and
reporting. It never adds built-in sharding on top of those lists. A missing or
stale manifest fails rather than silently using the built-in shard split.

Recalibrate before relying on routine WebKit shards whenever the reviewed
full-browser identity inventory changes (including a case's file or title),
the Playwright/WebKit browser revision changes, or the CI runner image,
architecture, Node major, or worker policy changes. A code-only test change
with none of those changes does not automatically require recalibration; use
the regular timing summaries to identify runtime drift. Dispatch
`suite: webkit-calibration` to collect four full-inventory reports with the
built-in split on the pinned runner. Only use reports from the same successful
run and revision when every WebKit case passes once with no runner errors,
skips, or retries. Run
`artifacts/run-calculator/scripts/webkit-shard-calibration.mjs` with those four
`ci-webkit-results.json` files to create a candidate manifest, then run
`check:e2e:ci-webkit-shards` and the WebKit selection tests before replacing
the checked-in manifest. The exact-once inventory guard remains required.
Manual dispatch supports
`suite: webkit-calibration`, `suite: full-browsers` (all eight full-engine
shards), or `suite: webkit` (all four full-WebKit shards), plus
`cold_browser_cache: true` to bypass browser restoration. Routine CI retains
all 43 lanes. Current cold- and warm-cache coverage, reliability, timing, and
remaining parity findings are recorded in
[`docs/full-webkit-ci-evidence.md`](../../../docs/full-webkit-ci-evidence.md).

To debug one Chromium release spec against the same local API/web server setup,
provide a disposable `DATABASE_URL` and pass the spec path as an argument:

```sh
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/browser_debug_e2e \
  pnpm --filter @workspace/run-calculator run test:e2e:release-debug \
  e2e/screen-off-wake.spec.ts
```

To run one named case, add Playwright's title filter:

```sh
DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:5432/browser_debug_e2e \
  pnpm --filter @workspace/run-calculator run test:e2e:release-debug \
  e2e/screen-off-wake.spec.ts --grep "exact test title"
```

This debug command is destructive and keeps the same disposable-database guard,
serial worker, Chromium project, suite exclusions, global setup, and local
server factory as the full release lane. It uses separate
`test-results/release-debug` and `playwright-report/release-debug` directories
and does not load the full-browser release reporter, even if
`PLAYWRIGHT_RELEASE_REPORT_PATH` is set. Its result is never release evidence.
The full `test:e2e` lane remains the only command that enforces the shared case
contract and may retain `release-evidence/browser-full/FINAL-REPORT.md`.
The command does not set the approved-mode variables itself: a remote database
whose name lacks an `e2e`, `test`, or `tmp` marker is rejected before cleanup.
Manual `suite: pwa-diagnostic` collects bounded service-worker lifecycle
evidence for the manual two-build handoff only. Its read-only worker observer
is absent from routine PWA runs and does not change activation, consume response
bodies, or record request query data.
Manual `suite: manager-diagnostic` runs the complete manager reload spec in
both browser engines to verify its authorized read-only error proofs.
Two diagnostic-only scopes help repair a broken baseline without rerunning all
lanes: `baseline-repairs` selects seven existing focused lanes plus two isolated
manager-reload diagnostic jobs (one per engine), while
`visual-baselines` captures candidate reference images in both engines on the
pinned CI image. Candidate capture explicitly uses `--update-snapshots`, uploads
the images for visual review, and is never selected by routine CI or reported
as full-browser coverage. Review candidates before committing references.


## Visual regression baselines

The visual suite is intentionally small: it covers a live production run, Mix
Plan, the Excel import review, the ended-run compact strip, and a phone stop
dialog. It uses a unique account, a generated workbook, and masks clocks,
timestamps, and date controls so snapshots describe layout rather than test
data or wall-clock time.

Run the comparisons with a disposable or explicitly approved test database:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e:visual
```

To intentionally update baselines, review the resulting images locally and
rerun with Playwright's explicit update flag:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator exec playwright test \
  --config playwright.visual.config.ts --update-snapshots
```

Never add `--update-snapshots` to CI. A failed comparison leaves the actual
image, expected image, and diff in `test-results/`; inspect all three before
accepting a baseline change. If the suite cannot reach the app, first start
the API and web workflows and verify `PLAYWRIGHT_BASE_URL`.

Run destructive browser coverage only with an approved disposable database:

```sh
E2E_TEST_DB=1 E2E_APPROVED_DESTRUCTIVE_MODE=1 \
  pnpm --filter @workspace/run-calculator run test:e2e
```

The main suite uses one worker to keep its factory-wide live-day reset
deterministic. A failed test may leave its own temporary server data behind;
rerun the suite only after confirming the disposable database boundary. The
global reset removes today’s live-day row before the next run, while per-suite
cleanup removes tracked accounts and entity fixtures.

## Accessibility smoke gate

Run `pnpm --filter @workspace/run-calculator run test:e2e:a11y` against the
artifact-managed app. It runs the sign-in, live run, manager setup, and import
review states at desktop and phone sizes without `global-setup.ts`, so it does
not clear `daily_sync`. Failures include the screen name, axe rule, affected
selector, and remediation summary. The suite is intentionally a separate gate;
it is not part of the client unit-test command.
