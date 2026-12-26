# Lucia's Legacy App

Lucia's production web calculator and API server. The application is published
and is being prepared for self-hosted operation. It contains the V1 calculator
and its supporting API; it is not the separate V2 application.

## Included

- `artifacts/run-calculator` — React/Vite web application.
- `artifacts/api-server` — Express API.
- `lib/` — shared packages required by those applications.
- `scripts/src/` — the build identity and small helper set used by V1.
- `docs/week-board-schedule.md` — how the week board, line stop target and changeover times work.

## Install, test, and build

Requires Node.js 26 and pnpm 10.26.1. The repository includes `.nvmrc` with the
required Node major version, and the root `package.json` pins the pnpm version.

```sh
pnpm install
pnpm test
pnpm build
```

For a self-hosted production process, build once during deployment and then
start the built API from the workspace root:

```sh
NODE_ENV=production pnpm build
NODE_ENV=production pnpm start
```

Keep `DATABASE_URL`, `AUTH_TOKEN_SECRET` (or the supported legacy
`SESSION_SECRET`), and the other runtime secrets in the host's environment or
secret manager. Do not run the development command or schema-push command as
the production process.

`pnpm test` is the quick local check. GitHub Actions adds the full workspace
tests, type checks, build, and a disposable PostgreSQL database on Linux; it
also builds and runs the portable checks on Windows. When a required check
cannot run in the local environment, use the matching hosted workflow and
verify its completed result against the intended revision. See
[automatic test coverage](docs/automated-test-coverage.md) for the complete
readiness result, focused diagnostics, and evidence limits.

## Self-hosting

The production API serves the built web application from the same process when
`NODE_ENV=production`. Configure `PORT`, `DATABASE_URL`, an authentication
secret (`AUTH_TOKEN_SECRET` or `SESSION_SECRET`; production secrets must be at
least 32 characters), and the application-specific integration settings
required by the features you enable. Run database migrations or the documented
schema setup before starting the API.

Use `/api/livez` for a process liveness probe and `/api/readyz` for a readiness
probe. A deployment should not route traffic until readiness succeeds; the
server listens before startup initialization and reports database and audit
protection failures through readiness.

Before moving production data, follow the [PostgreSQL backup and isolated-restore
runbook](docs/postgresql-backup-restore.md) and rehearse restore and rollback on
an isolated database.

The **Legacy automated readiness** workflow coordinates the workspace, security,
browser, mobile-web, and API-load jobs into one fail-closed result for PRs,
`main`, weekday schedules, and manual dispatch. Focused Firefox desktop and
narrow-screen journeys complement the existing Chromium/WebKit coverage. See
[automatic test coverage](docs/automated-test-coverage.md) for the suite map,
maintenance rules and explicit limits. This is automated regression evidence,
not production release approval.

The [earlier-test transfer audit](docs/testing/earlier-transfer-audit.md)
accounts for each of the 82 added/changed declaration sites from the earlier
work in the other Lucia repository. It identifies exact native evidence,
compatible ports and explicit architectural exclusions instead of claiming
all tests were copied or every historical assertion is equivalent.

The Playwright workflow splits ordinary Chromium regressions into four shards,
each with its own disposable PostgreSQL service, API, web process, and one
browser worker. Independent matrix jobs run the phone, accessibility,
sync-recovery, WebKit, PWA handoff, calendar, reduced-motion, recipe-picker,
audited import, authority recovery, CSP, and measured-opening
harnesses. Jobs do not cancel the remaining lanes when one fails. HTML reports,
failure traces, and screenshots are retained for 14 days.

`playwright.ci.config.ts` deliberately does not load the archived release-evidence
reporter. The legacy release command is still serial and its complete-inventory
contract is unchanged; GitHub test results are not production-release approval.
The Docker/Caddy browser harness cannot run in this standalone Replit archive
because those deployment files were deliberately not imported. Private source
workbook and physical-device cases retain their existing opt-in gates; no real
production workbooks or production data are used by CI.
Importer unit suites that require the omitted private workbook/source library
are explicitly reported as skipped when those fixtures are absent. Restoring
the fixtures re-enables those suites; synthetic importer and alias unit tests
continue to run. Optional Docker/Caddy and mockup-sandbox checks do not apply to
this archive.
Reduced-motion checks always exercise the calculator. Its two optional packing
preview surfaces and their server are included only when the separate mockup
artifact is present; these preview scenarios are unavailable in this archive.

Workspace declaration outputs are built before type checking. Available web
unit tests run in CI, but the separate 150-second/four-CPU local performance gate is
not applied to shared GitHub runners. API integration tests use disposable
databases on Linux; Windows runs portable API/library/web unit tests, type
checks, and the production build without requiring PostgreSQL.

Mobile checks are browser/PWA checks, not native app builds. The Linux Playwright
lane uses mobile-device emulation. The macOS lane checks the PWA in WebKit; it
does not claim to be physical iOS Safari. Physical Android and iOS smoke tests
are available from **workflow_dispatch** only when
`PLAYWRIGHT_CI_BASE_URL`, `PLAYWRIGHT_REAL_MOBILE_WS_ENDPOINT`, and/or
`PLAYWRIGHT_REAL_IOS_SAFARI_WS_ENDPOINT` are configured. The test URL must point
to an isolated test deployment, never production.

Security automation audits the complete pnpm dependency graph, reviews changed
dependencies on pull requests, and runs CodeQL's extended JavaScript/TypeScript
queries. A tested, dependency-free credential-pattern check scans tracked text
files (up to 1 MiB each) without printing matched values. It is deliberately
limited to high-confidence patterns, not a full history or privacy scan.
To scan leaked credentials before they enter Git history, also enable
GitHub secret scanning and push protection in the repository's Security
settings when available. GitHub branch-protection rules for required checks
must be enabled separately in repository settings.

## PostgreSQL backup and recovery

See the [operator backup and isolated-restore runbook](docs/postgresql-backup-restore.md)
for encrypted logical backups, integrity checks, role/extension prerequisites,
recovery verification, retention, free-tier offsite storage (S3-compatible R2/B2 or
separate private GitHub Releases), and redacted webhook alerting. Use
`node scripts/src/postgres-backup.mjs --help` for manual backup/restore commands and
`node scripts/src/postgres-backup-offsite.mjs --help` (or `.github/workflows/production-backup.yml`,
opt-in via `PRODUCTION_BACKUP_ENABLED=true`) for scheduled offsite backups and health checks.
Database backups do **not** preserve unsynchronized/offline browser-local data.

## Deliberate repository boundaries

- No production database, customer workbook, account/session record, credential,
  dependency directory, build output, or generated test evidence is included.
- The source-library reconciliation capture endpoint and its bundled production
  evidence are not included in this repository.

## Agent guidance

The tracked V1 browser, sync-invariant, importer, and Fast-check guides are in
`.agents/skills/`; the audit at
[`docs/agent-skills-audit.md`](docs/agent-skills-audit.md) records their scope,
related skill candidates, and current workspace-only skill limitations. The
`.local/` directory is Git-ignored, so its custom skills are not part of this
repository snapshot. Run `pnpm run check:agent-guide-references` to check only
the tracked skill guides, or `pnpm run check:project-guide-references` to check
the tracked root guides and Markdown files in `docs/`. Both checks also run
through `pnpm test`.

See [SOURCE.md](SOURCE.md) for the pinned source revision and application baseline.
