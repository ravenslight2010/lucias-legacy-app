---
name: v1-browser-regression
description: >-
  Use when adding, changing, or verifying browser regressions in the standalone
  V1 calculator and API repository. Do not use for Lucia V2 browser tests.
---

# V1 browser regression

This repository is the V1 archive: the React/Vite app is
`artifacts/run-calculator` and the Express API is `artifacts/api-server`.
For Lucia V2 browser tests, use the V2 browser-regression guidance instead.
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

## Triage a skipped or unattempted test

Use [Automated V1 test coverage](../../../docs/automated-test-coverage.md) as
the source of truth for required gates, known test-level skips, and focused-lane
assignments. Do not copy that inventory here or infer an assignment from a
workflow name.

For each result being explained, record:

1. The workflow and job/lane, plus the run ID and `run_attempt`.
2. The tested revision: push/manual-dispatch commit SHA, or the current PR head
   (a PR run may display a merge commit SHA).
3. The retained test report and its summary: assigned, attempted, passed,
   skipped, failed, and runner-error counts where available.
4. The exact skip annotation/reason, or the report's indication that the case
   was never attempted.
5. The documented lane responsible for that case and its matching report.

Use the following classifications:

- A skip is an **intentional lane split** only when the coverage policy names
  both the exclusion and its assigned lane, and the assigned lane attempted the
  case successfully on the intended revision. A documented test-level opt-out
  may instead be classified as intentionally outside automated coverage, with
  its policy reason; do not describe it as a passing test.
- A skip or unattempted case in the lane that owns it is **incomplete required
  coverage**, not a pass. Investigate the reason and fix or rerun that lane.
- If the run targets a different revision or attempt, its result is not
  evidence for the intended change. Do not substitute a green result from an
  earlier run.
- If the test report is missing or unreadable, report coverage as **unavailable**.
  Do not infer zero skips or successful execution from a green job or aggregate.
- A manually dispatched focused workflow is diagnostic evidence only; it does
  not replace the complete `Legacy automated readiness` result.

Examples to apply when reviewing a report:

| Evidence observed | Classification |
| --- | --- |
| A full suite omits a case documented as `@focused-only`; the assigned focused lane has a readable report for the intended revision and attempt showing the case passed. | Intentional lane split; count coverage from the focused lane, not the excluding suite. |
| The owning focused lane reports the case skipped or never attempted, even though the skip reason looks plausible. | Incomplete required coverage; the reason does not turn an owning-lane skip into a pass. |
| A matching workflow passed, but its SHA or PR head is not the revision under review. | Wrong-revision evidence; the intended change remains unverified. |
| The job is green but its retained test report is missing or unreadable. | Coverage unavailable; request or regenerate the matching report before claiming test execution. |

This web app uses automated browser testing and device/browser emulation. It
does not require physical-device tests; report only the emulated browser,
viewport, and environment that actually ran.
