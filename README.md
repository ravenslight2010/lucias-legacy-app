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

The focused test command runs build-identity checks, selected API unit tests,
and the web deferred-home boundary test. Other database-backed and browser
tests may require separately configured local services or browsers.

## Deliberate archive boundaries

- No V2 application, production database, customer workbook, account/session
  record, credential, dependency directory, build output, or generated test
  evidence is included.
- The source-library reconciliation capture endpoint and its bundled
  production evidence are omitted from this public archive.
- The initial commit is a clean source snapshot. Upstream Git history is not
  included or implied.

See [SOURCE.md](SOURCE.md) for the pinned upstream revision and V1 baseline.
