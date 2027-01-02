# Lucia's App: Development and Self-Hosting Notes

This repository contains the published Lucia application and its React/Vite
frontend, Express backend, pnpm workspace, and PostgreSQL schema. Replit remains
a supported development/hosting environment while self-hosted deployment is
being prepared. No production data or credentials belong in the repository.

## Runtime and commands

- Node.js 26 (configured in `.replit`), pnpm 10.34.10.
- Run workspace commands through `bash scripts/src/run-project-pnpm.sh`.
  The helper disables pnpm auto-version-management, so it runs whichever pnpm
  Replit provides, which can be an older patch than the pin.
- Expected local difference: Replit's `nodejs-26` module supplies `node` 26, but
  its `pnpm` launcher is hardcoded to Node 24. An `Unsupported engine` warning
  naming Node 24 describes pnpm's own runtime; check project code with `node -v`.
  The module, not `.nvmrc` or `packageManager`, selects these local versions.
  GitHub Actions pins its versions in each workflow.
- To run a command with the exact pinned pnpm on Node 26, opt in for that command
  only: `npm_config_manage_package_manager_versions=true pnpm <command>`. Call
  `pnpm` directly, because the helper overrides this setting. It may download
  pnpm on first use. Do not enable it in `.npmrc` or for Publishing, and do not
  use it with a newer pnpm major pin, which has previously caused a startup loop.
- Install: `bash scripts/src/run-project-pnpm.sh install --frozen-lockfile`.
- Test: `bash scripts/src/run-project-pnpm.sh test`.
- Startup guard tests:
  `node --experimental-strip-types --test scripts/src/start-api-development.test.mts`.
- Build both apps: `bash scripts/src/run-project-pnpm.sh build`.

## Test selection and hosted verification

- Run the relevant checks available in this environment. A test, type-check, or
  build that executes and fails is a real failure to investigate; do not relabel
  it as an environment limitation.
- Identify required checks that this environment cannot run, such as checks
  requiring a different operating system, disposable PostgreSQL service, browser
  engine, or hosted-runner resources. Use the matching
  GitHub Actions workflow rather than treating the missing infrastructure as a
  test failure or substituting a weaker local check.
- Use **Legacy automated readiness** (`.github/workflows/readiness.yml`) for the
  complete repository result. It coordinates all required checks into one
  fail-closed summary. It runs on pull requests, main pushes, weekday schedules,
  and manual dispatch. A successful run can trigger auto-merge for an open pull
  request when its other checks are green.
- Use the focused `CI`, `Playwright`, `Security and dependencies`, `Mobile
  browser coverage`, or `API load workload` workflows for diagnosis. They
  support manual dispatch, but a focused run is not a complete readiness result.
  Playwright accepts the `suite` input. CI's default manual run includes its
  normal Linux and Windows lanes; setting
  `run_windows_installer_acceptance` to true runs the real installer lane
  instead of the normal lanes. The separate Windows installer workflow
  exercises the public download and installation path.
- Before reporting hosted verification, inspect the completed run and its
  attempt. For a push or manual dispatch, confirm the run's commit SHA is the
  intended revision. For a pull request, confirm the run belongs to that PR and
  tests its current head; GitHub may identify the pull-request run by a merge
  commit SHA. Do not reuse a green result from an earlier revision or attempt.
  Changes that are uncommitted or absent from the remote cannot be verified by
  GitHub Actions.
- Report checks as unverified when they are failed, skipped at the workflow/job
  level, cancelled, still running, for another revision, or inaccessible. If
  permissions or GitHub access prevent triggering or inspecting a run, state
  that as a blocker and name the repository owner action needed to provide
  access or share the matching completed result. Do not imply that a run was
  triggered when it was not.
- Readiness cancels an older in-progress run when a newer commit arrives on the
  same ref. Treat that as superseded evidence, not as a pass or test failure;
  verify the latest revision's own complete run.
- A successful workflow does not mean every opt-in or private-fixture test ran.
  Inspect test reports and describe only the evidence actually produced. CI is
  not production-release approval or physical-device evidence.

## GitHub browser coverage

- Readiness is fail-closed and runs on pull requests, main pushes, scheduled
  runs, and manual dispatch. The full four-shard Playwright Chromium and WebKit
  suites run on Linux and Windows. The existing Firefox desktop and narrow-screen
  lifecycle/reconnect lanes run on both operating systems as well.
- Branded Google Chrome runs as a distinct Linux channel check. Native Safari
  runs on macOS through Apple WebDriver; Playwright WebKit remains separately
  labeled and is not claimed as Safari. The existing macOS PWA offline check
  uses Playwright WebKit emulation; it is not a second native Safari check.
- Mobile viewport, touch, and PWA scenarios use browser emulation. No
  physical-device endpoint or native Android/iOS application build is required.
- The current planning estimate for app device usage is 40% iOS, 30% Android,
  and 30% Windows. Use it to prioritize simulated coverage; it is an estimate,
  not measured telemetry, and does not reduce full readiness on pull requests
  or main pushes.
- The uncached Chromium/WebKit installation smoke runs when browser-toolchain
  files change, on schedule, or by manual dispatch. Its summary explains when it
  is intentionally omitted; the full browser regression matrix still runs on
  every pull request and main push.
- The system-CA CSP browser lane is Linux-only because it installs a temporary
  certificate in Ubuntu's trust store.
- Windows repeats the shared browser matrix and adds runner minutes. Focused
  Chrome and Safari checks establish browser identity without duplicating every
  full suite on those platforms; no paid device service is needed.

## Preview

Start the existing managed workflows:

- `artifacts/run-calculator: web` — Vite on `0.0.0.0:5000`.
- `artifacts/api-server: API Server` — Express on port 8080. Development startup
  installs the existing audit protections, builds the API, then starts the bundle.
  It intentionally does not watch/rebuild the server on every file change.

The frontend uses relative `/api` requests; Vite proxies them to the API.
`/api/healthz` and `/api/readyz` report database, startup, audit-protection, and
background-worker readiness. `/api/livez` is the lightweight process probe.

## Development database and access

The development PostgreSQL database was empty at import. Its existing Drizzle
schema was initialized using:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/db exec drizzle-kit push --config ./drizzle.config.ts
bash scripts/src/run-project-pnpm.sh --filter @workspace/db run apply-audit-log-protection
```

The user approved the repository's audit-history and QC event protections.
Readiness requires the append-only audit and QC triggers plus their guard
functions. The restricted `audit_maintenance` role enables optional guarded
audit redaction/deletion; if Publish does not create that role, normal app
traffic still starts while those maintenance actions remain unavailable.
`db/production-objects.sql` is an optional, manual-only maintenance setup, not a
prerequisite for publishing. Never add production DDL to build or startup.

`DATABASE_URL` and `SESSION_SECRET` are provided through the environment.
Never print them or commit credentials.

For the first real manager account, configure `INITIAL_MANAGER_USERNAME` and
`INITIAL_MANAGER_ACCESS_CODE` through workspace Secrets. Restart the API, choose
**Create staff account**, use that exact username and the access code in the
facility-code field, and choose the account password in the app. Do not give
ordinary staff this bootstrap code. `STAFF_SIGNUP_CODE` is optional for subsequent
operator signups; the existing manager tools can also manage onboarding.
The pre-existing development sandbox does not count as a real manager.

AI provider credentials were not imported. Basic startup and the calculator
do not require them, but AI-backed features will remain unavailable until an
approved Gemini or local-model connection is configured. The health endpoint
reports this optional dependency as a warning rather than pretending it works.

## Reliability boundaries

The existing API already includes bounded database acquisition (900 ms,
10 connections by default), startup readiness gates, authenticated routes,
auth throttling, background-job concurrency limits, adaptive idle polling,
capacity telemetry, structured error handling, and shutdown hooks.
Keep these controls in place. A successful readiness smoke is not evidence
that historical overload under real production traffic has been resolved.
Production deployment and authenticated workload load-testing require a
deployment-target rehearsal; passing Preview checks alone is not production
capacity evidence.
