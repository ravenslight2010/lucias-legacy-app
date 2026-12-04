# API overload workload evidence

## Reproduce

Run from the repository root:

```sh
bash scripts/src/run-project-pnpm.sh --filter @workspace/api-server run test:load:isolated
```

The runner creates a fresh PostgreSQL cluster on loopback with a temporary
socket directory, pushes the development schema, runs the API workload tests,
and removes the cluster. It does not use the project's configured database.
The generated numeric metrics are written to
`generated-artifacts/api-load-workload/metrics.json`; that output is excluded
from Git and deployment bundles.

No production data or paid AI service was used. AI-dependent behavior was not
part of this test.

## Scenario and configuration

The recovery scenario follows the supplied sequence: one active run receives a
manual packaging correction and resume command; a sleeping device wakes with
an older snapshot; then sync recovery, import work, and background jobs overlap.

The burst combines:

- 12 concurrent stale-snapshot recovery writes
- 4 synthetic import previews and 1 reviewed import apply
- 8 queued server jobs: 4 scheduled evaluations and 4 mutation compactions
- A worker concurrency of 2
- A database pool maximum of 10

The broader suite also runs two API processes through readiness probes while
scheduled sync writes are active. The full isolated suite passed all 4 tests.

## Latest measured results

| Measure | Result |
| --- | ---: |
| Recovery-burst request latency, p50 / p95 / p99 | 68.7 / 80.4 / 81.5 ms |
| Maximum recovery-burst request latency | 81.5 ms |
| Peak in-flight HTTP requests | 16 |
| Peak database pool waiters during recovery | 3 |
| Database pool waiters after recovery | 0 |
| Event-loop delay, p50 / p95 / p99 / max | 20 / 22 / 29 / 38 ms |
| Background jobs completed / unsuccessful | 8 / 0 |
| Peak queued-job backlog | 8 |
| Time to drain the queued jobs | 362 ms |
| Readiness p95 across two API processes | 176.1 ms |
| Readiness pool waiters at drain | 0 |
| Test assertion failures | 0 |

The complete sample is in the generated metrics file. Timings are one local
development run, not a production benchmark or a statistical service-level
guarantee.

## Practical capacity guidance

This establishes a verified operating point for a single API process with a
10-connection database pool and a worker concurrency of 2. At that point, the
recovery burst drained its short pool queue, event-loop delay remained below
40 ms, all jobs completed, and no correctness assertion failed. No runtime
bottleneck was reproduced, so this task does not change server capacity or
correctness controls.

For this configuration, treat **12 simultaneous stale sync retries, 4 import
previews plus 1 apply, and an 8-job backlog** as the tested envelope—not as a
hard maximum. Larger bursts have not been measured. If expected work exceeds
that envelope, repeat the test at the planned deployment size before using a
higher capacity limit. Keep the existing bounded database acquisition and
worker controls enabled.

The initial load fixture also attempted to change command-owned production
fields through generic sync, which the API correctly rejected. The fixture now
uses scheduled non-operational sync writes and completed synthetic live-run
records; no server validation or authority checks were bypassed.
