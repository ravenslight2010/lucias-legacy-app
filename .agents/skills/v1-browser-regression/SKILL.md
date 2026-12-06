---
name: v1-browser-regression
description: >-
  Use when adding, changing, or verifying browser regressions in this
  standalone V1 calculator and API repository.
---

# V1 browser regression

This repository is the V1 archive: the React/Vite app is
`artifacts/run-calculator` and the Express API is `artifacts/api-server`.
Do not use V2 application paths or a V2-specific authentication harness here.
Before choosing a browser check, read
[`artifacts/run-calculator/e2e/README.md`](../../../artifacts/run-calculator/e2e/README.md)
for the current suite boundaries and commands.

## Choose the smallest useful check

- For client logic, run the owning Vitest file, for example:
  `bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator exec vitest run src/<name>.test.ts`.
- For browser-spec syntax without starting a browser or connecting to a
  database, run:
  `bash scripts/src/run-project-pnpm.sh --filter @workspace/run-calculator run check:e2e:syntax -- e2e/<name>.spec.ts`.
- Use the focused Playwright config and package script documented for the
  scenario. Do not substitute the broad default config when a dedicated,
  isolated suite exists.

## Respect suite and database boundaries

- Treat the e2e README's suite table as authoritative for setup, cleanup,
  destructive behavior, browser coverage, and what a passing result proves.
- Use only an isolated disposable test database for tests that create accounts,
  reset sync rows, or write application data. Never target production or a
  shared operational database. `E2E_TEST_DB=1` and
  `E2E_APPROVED_DESTRUCTIVE_MODE=1` are explicit test-mode gates, not a reason
  to use a non-test database.
- When a suite uses local release servers, confirm it starts the API against
  the isolated `DATABASE_URL`; do not assume a remote preview or
  `REPLIT_DEV_DOMAIN` is safe.
- Keep test accounts and fixtures unique to the run, and use the owning suite's
  cleanup. Do not delete unrelated data to reset a test.
- Keep credentials, real facility data, and personal data out of fixtures,
  logs, screenshots, and commits.

## Report evidence accurately

Prefer accessible names and Playwright's waiting assertions. Verify saved state
after reload when persistence is part of the scenario. Browser emulation,
WebKit, or a visual screenshot is not physical-device verification; state
exactly which browser and environment ran, and call out checks that were not
run.
