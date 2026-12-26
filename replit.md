# Lucia's App: Development and Self-Hosting Notes

This repository contains the published Lucia application and its React/Vite
frontend, Express backend, pnpm workspace, and PostgreSQL schema. Replit remains
a supported development/hosting environment while self-hosted deployment is
being prepared. No production data or credentials belong in the repository.

## Runtime and commands

- Node.js 26 (configured in `.replit`), pnpm 10.26.1.
- Run workspace commands through `bash scripts/src/run-project-pnpm.sh`.
  The helper disables pnpm auto-version-management and runs the workspace-aligned pnpm release.
- Install: `bash scripts/src/run-project-pnpm.sh install --frozen-lockfile`.
- Test: `bash scripts/src/run-project-pnpm.sh test`.
- Startup guard tests:
  `node --experimental-strip-types --test scripts/src/start-api-development.test.mts`.
- Build both apps: `bash scripts/src/run-project-pnpm.sh build`.

## GitHub browser coverage

- Readiness is fail-closed and runs on pull requests, branch pushes, scheduled
  runs, and manual dispatch. The full shared Playwright matrix runs on Linux and
  Windows for Chromium, Firefox, and WebKit.
- Branded Google Chrome runs as a distinct Linux channel check. Native Safari
  runs on macOS through Apple WebDriver; Playwright WebKit remains separately
  labeled and is not claimed as Safari.
- Mobile viewport, touch, and PWA scenarios use browser emulation. No
  physical-device endpoint or native Android/iOS application build is required.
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
