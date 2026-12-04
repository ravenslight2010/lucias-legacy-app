# Lucia Legacy App

Standalone archive of the V1 web calculator and API server from the
Production Run Calculator project. This snapshot is for legacy reference and
focused development; it is not the current V2 application.

## Included

- `artifacts/run-calculator` — V1 React/Vite web application.
- `artifacts/api-server` — V1 Express API.
- `lib/` — shared packages required by those applications.
- `scripts/src/` — the build identity and small helper set used by V1.

## Install, test, and build

Requires Node.js 24 and pnpm 12.

```sh
pnpm install
pnpm test
pnpm build
```

`pnpm test` is the quick local check. GitHub Actions adds the full workspace
tests, type checks, build, and a disposable PostgreSQL database on Linux; it
also builds and runs the portable checks on Windows.

The Playwright workflow runs the complete Chromium release contract plus the
focused phone, accessibility, sync-recovery, WebKit, and PWA handoff suites.
Its database is disposable and is initialized only for CI. The release contract
stays serial because it resets shared test-day state and verifies its complete
case inventory.

Mobile checks are browser/PWA checks, not native app builds. The Linux Playwright
lane uses mobile-device emulation. The macOS lane checks the PWA in WebKit; it
does not claim to be physical iOS Safari. Physical Android and iOS smoke tests
are available from **workflow_dispatch** only when
`PLAYWRIGHT_CI_BASE_URL`, `PLAYWRIGHT_REAL_MOBILE_WS_ENDPOINT`, and/or
`PLAYWRIGHT_REAL_IOS_SAFARI_WS_ENDPOINT` are configured. The test URL must point
to an isolated test deployment, never production.

Security automation audits the complete pnpm dependency graph, reviews changed
dependencies on pull requests, and runs CodeQL's extended JavaScript/TypeScript
queries. To scan leaked credentials before they enter Git history, also enable
GitHub secret scanning and push protection in the repository's Security
settings when available. GitHub branch-protection rules for required checks
must be enabled separately in repository settings.

## Deliberate archive boundaries

- No V2 application, production database, customer workbook, account/session
  record, credential, dependency directory, build output, or generated test
  evidence is included.
- The source-library reconciliation capture endpoint and its bundled
  production evidence are omitted from this public archive.
- The initial commit is a clean source snapshot. Upstream Git history is not
  included or implied.

See [SOURCE.md](SOURCE.md) for the pinned upstream revision and V1 baseline.
