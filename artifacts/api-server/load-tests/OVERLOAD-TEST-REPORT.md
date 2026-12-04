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
manual packaging correction and resume command; eight sleeping devices wake
with older snapshots; then sync recovery, import work, and background jobs
overlap.

The burst combines:

- 12 concurrent stale-snapshot recovery writes
- 4 synthetic import previews and 1 reviewed import apply
- 8 queued server jobs: 4 scheduled evaluations and 4 mutation compactions
- A worker concurrency of 2
- A database pool maximum of 10

After the combined recovery scenario, the isolated workload runs a backlog
sweep at 32, 64, and 128 jobs. Each point queues equal numbers of scheduled
evaluations and mutation compactions, starts the same two-worker loop, and
overlaps 12 stale-device recovery writes. It records the starting and peak
backlog, drain duration, recovery request latency, and pool waiters.

The broader suite also runs two API processes through readiness probes while
scheduled sync writes are active. The full isolated suite passed all 4 tests.

## Latest measured results

| Measure | Result |
| --- | ---: |
| Combined recovery request latency, p50 / p95 / p99 | 35.6 / 57.2 / 58.1 ms |
| Maximum combined recovery request latency | 58.1 ms |
| Peak in-flight HTTP requests | 16 |
| Peak database pool waiters during combined recovery | 8 |
| Database pool waiters after recovery | 0 |
| Recovery-burst event-loop delay, p50 / p95 / p99 / max | 10.0 / 12.8 / 12.8 / 12.8 ms |
| Overall event-loop delay, p50 / p95 / p99 / max | 20 / 22 / 31 / 44 ms |
| Background jobs completed / unsuccessful | 8 / 0 |
| Peak queued-job backlog | 8 |
| Time to drain the queued jobs | 348 ms |
| Readiness p95 across two API processes | 191.6 ms |
| Readiness pool waiters at drain | 0 |
| Test assertion failures | 0 |

### Concurrent recovery while draining larger backlogs

Each row is one local run with 12 stale-device recovery requests overlapping
the job drain. The latency values are p50 / p95 / p99; for 12 requests, p99 is
the maximum sample.

| Queued jobs | Completed / unsuccessful | Drain time | Recovery latency p50 / p95 / p99 | Peak pool waiters | Waiters at drain / after requests |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | 32 / 0 | 1.54 s | 29.6 / 38.3 / 38.3 ms | 4 | 0 / 0 |
| 64 | 64 / 0 | 3.14 s | 37.0 / 48.3 / 48.3 ms | 5 | 0 / 0 |
| 128 | 128 / 0 | 6.33 s | 44.6 / 50.9 / 50.9 ms | 3 | 0 / 0 |

The complete sample is in the generated metrics file. Timings are one local
development run, not a production benchmark or a statistical service-level
guarantee.

## Practical capacity guidance

For a single API process with a 10-connection database pool and worker
concurrency 2, the sweep completed all jobs at every point through 128. Drain
time grew from 1.54 seconds at 32 jobs to 6.33 seconds at 128, while the
recovery-write p95 remained below 51 ms and sampled pool waiters returned to
zero at drain. This run did not find a sharp recovery-latency or pool-wait
breakpoint through 128 jobs; it did confirm that total drain time grows
materially with backlog size. No correctness assertion failed.

Treat **128 queued jobs** as the largest backlog measured for this
configuration, not as a hard queue limit or a production service-level
guarantee. Backlogs above 128, longer-running job handlers, and different
deployment sizes remain unmeasured. Repeat the sweep at the planned deployment
size before setting a higher operating limit. Keep the existing bounded
database acquisition, worker concurrency, leases, and retry controls enabled.

The initial load fixture also attempted to change command-owned production
fields through generic sync, which the API correctly rejected. The fixture now
uses scheduled non-operational sync writes and completed synthetic live-run
records; no server validation or authority checks were bypassed.
