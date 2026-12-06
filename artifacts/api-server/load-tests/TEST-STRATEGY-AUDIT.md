# Calculator and API test strategy audit

## Coverage map

| Critical behavior | Unit and component evidence | API/database evidence | Browser and platform evidence | What a pass establishes |
| --- | --- | --- | --- | --- |
| Run calculations, lifecycle controls, and stock finalization | Calculator Vitest suites cover calculation rules, run state, automatic tracking, command queues, client persistence, and client warehouse/mix-plan calculations. | Inventory and sync integration suites exercise real SQL, idempotency, locking, scope, rollback, and server-derived consumption. The warehouse and mix-plan API calculators have unit tests, but their multi-table route assembly has no direct integration test in the reviewed inventory. | Playwright covers start/pause/resume, corrections, wake/recovery, multi-device convergence, and stock workflows in browser contexts. | Pure rules and tested database transactions behave as asserted; browser journeys prove the selected flows work in the tested browser setup. |
| Offline edits, canonical sync, reconnect, and resets | Client suites cover the outbox, sync baseline gates, reset fences, retry ownership, and canonical adoption. | Sync integration tests cover complete/partial writes, epochs, conflicts, reset boundaries, SSE framing, and concurrency. A dedicated convergence integration lane uses a disposable database. | Focused Playwright suites cover sleep/offline/wake, sync convergence, reconnect baselines, and stalled live-stream recovery. | Tested clients and API converge under the injected failures and browser-emulated conditions; this does not guarantee every real network or device lifecycle. |
| Authentication, roles, privacy, and facility scope | Client auth/session race and error handling have focused tests. | Middleware, role, session, audit-log, and scope-isolation tests cover authentication, capabilities, access boundaries, exports, and protected data. | Authenticated browser flows cover manager/operator and import/QC workflows; accessibility checks scan public and sandbox-authenticated screens. | The tested routes enforce their asserted access rules. A passing route test does not establish security for untested routes or integrations. |
| Imports, shared records, and durable data | Import, merge, review, persistence, and retry logic has focused client tests. | Import-operation and master-data integration suites exercise real persistence, stale-write handling, idempotency, rollback, and scope. | Browser tests cover reviewed imports, reload persistence, PWA handoff, and selected responsive journeys. | Tested data transitions survive the specified retries and reloads; real user datasets and production migration history are not exercised. |
| Build, accessibility, and supply-chain safeguards | Unit suites run on Linux and Windows; type checks and production builds run on both. | API unit/database suites run in Linux; portable API unit suites run on Windows. | Chromium lanes run on Linux; a macOS WebKit PWA lane runs selected emulated projects. | These jobs check the configured runners and engines only; runner success is not inferred by this audit. |
| Test-data and credential safety | Browser fixture tests check parameterized cleanup SQL and local API origins. The API load-test isolation contract now has direct unit coverage. | Database integration suites create disposable databases; the load workload uses a fresh local PostgreSQL cluster and requires an exact runner-owned database identity. | Browser suites document disposable database gates and fixture cleanup. | The tested guards reject the covered unsafe configurations before the workload starts; they do not make an incorrectly configured external database disposable. |

## Highest-value gap closed

The synthetic API load test had a strict environment/database guard, but that
guard lived inside the long-running load test and had no fast direct regression
tests. A future change could have weakened a production-data safety check
without a focused test failing.

The guard is now a pure helper with direct tests for the accepted disposable
loopback configuration and for rejection of production/deployed modes, missing
test-runner gates, a mismatched port, a remote host, unsupported protocol,
wrong credentials or database name, URL options, missing/malformed URLs, and a
metrics path outside the runner-owned output. These tests do not start
PostgreSQL, connect to a database, or run synthetic load.

## Remaining risks, ranked by impact and evidence

1. **Physical device and operating-system lifecycle behavior — high impact,
   unavailable evidence.** CI runs browser emulation and selected WebKit/PWA
   projects. Physical Android Chrome and iOS Safari/PWA jobs are optional and
   report `NOT RUN` when device services are not configured. Emulation does not
   prove real device sleep, background suspension, storage pressure, or
   installed-PWA behavior. No native mobile app is present in this V1 suite.
2. **Production capacity and real infrastructure — high impact, intentionally
   unproven.** `load-tests/OVERLOAD-TEST-REPORT.md` labels its measurements as
   local synthetic evidence and explicitly excludes production capacity,
   deployed machine size, remote database/network latency, and service-level
   guarantees. Do not use those timings as a production guarantee.
3. **Cross-browser breadth — medium impact, known boundary.** Chromium receives
   the broadest browser inventory; WebKit runs selected release and PWA flows,
   not the complete Chromium suite. Expanding WebKit CI coverage is already
   tracked separately, so this audit does not add overlapping lanes.
4. **Server-computed warehouse and mix-plan snapshot assembly — medium-high
   impact, limited evidence.** Pure calculator tests cover the math, while the
   reviewed inventory has no direct API integration test for assembling the
   snapshot from scoped inventory, recipes, schedules, and surplus records.
   Incorrect assembly could make stock-planning summaries differ from
   canonical data.
5. **Route-by-route authorization assurance — medium impact, residual
   maintenance risk.** Shared middleware, role integration, and broad endpoint
   suites establish important boundaries, but security depends on each newly
   added route being included in those checks. Continue adding real-router
   authorization tests when introducing protected endpoints.

## Verification evidence and limits

Focused guard verification:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/api-server exec vitest run src/lib/apiLoadTestSafety.test.ts
bash scripts/src/run-project-pnpm.sh --filter @workspace/api-server run typecheck
bash scripts/src/run-project-pnpm.sh --filter @workspace/api-server run test:load:isolated
```

Results: the focused guard suite passed all 16 tests; API type-checking passed;
the isolated load suite passed all 5 tests in 51.61 seconds using its fresh
local PostgreSQL cluster. The guard unit suite is deterministic and
database-free. Any load timings or throughput from that local run are synthetic
and machine-sensitive, not evidence of production capacity. Physical-device and
production verification were not performed.
