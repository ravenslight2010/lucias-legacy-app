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

The recovery scenario follows the supplied sequence: active runs receive a
manual packaging correction and resume command; **30 sleeping devices** wake
with older snapshots; then sync recovery, import work, and background jobs
overlap. It also captures a matched wake comparison: 30 control devices wake
while eight jobs are queued but the worker is stopped, followed by 30 devices
with the worker running against the same queued workload and reset epoch. Each
cohort records foreground-sync and background-job checkouts, wake latency, and
peak pool waiters.

The burst combines:

- 30 wake reads plus 12 concurrent stale-snapshot recovery writes
- 4 synthetic import previews and 1 reviewed import apply
- 8 queued server jobs: 4 scheduled evaluations and 4 mutation compactions
- A worker concurrency of 2
- A database pool maximum of 10
- At most 32 concurrent HTTP requests from the harness

After the combined recovery scenario, the isolated workload runs a backlog
sweep at 32, 64, and 128 jobs. Each point queues equal numbers of scheduled
evaluations and mutation compactions, starts the same two-worker loop, and
overlaps 12 stale-device recovery writes. It records the starting and peak
backlog, drain duration, recovery request latency, and pool waiters.

The suite also runs a reset race (30 sleeping devices sending stale writes
across a day reset) and two API processes through readiness probes while
scheduled sync writes are active. The full isolated suite passed all 5 tests.

## Latest measured results

| Measure | Result |
| --- | ---: |
| Overall recovery request latency, p50 / p95 / p99 | 34.1 / 60.3 / 65.6 ms |
| Maximum overall recovery request latency | 66.5 ms |
| Peak in-flight HTTP requests | 30 |
| Peak database pool waiters during recovery | 22 |
| Database pool waiters after recovery | 0 |
| Recovery-burst event-loop delay, p50 / p95 / p99 / max | 10.6 / 12.9 / 14.7 / 14.7 ms |
| Overall event-loop delay, p50 / p95 / p99 / max | 20 / 23 / 28 / 39 ms |
| Background jobs completed / unsuccessful | 8 / 0 |
| Peak queued-job backlog | 8 |
| Time to drain the queued jobs | 386 ms |
| Reset race: stale writes rejected / p95 / peak waiters / waiters at drain | 30 / 89.1 ms / 20 / 0 |
| Readiness p95 across two API processes | 152.8 ms |
| Readiness pool waiters at drain | 0 |
| Test assertion failures | 0 |

### Matched wake comparison and interpretation

| Cohort | Run 1 wake p95 | Run 2 wake p95 | Background-job checkouts | Foreground-sync checkouts | Peak waiters |
| --- | ---: | ---: | ---: | ---: | ---: |
| Worker stopped | 57.0 ms | 49.9 ms | 0 / 0 | 30 / 30 | 20 / 20 |
| Worker active | 51.0 ms | 52.4 ms | 9 / 11 | 30 / 30 | 22 / 22 |

Each run began with the same eight queued jobs and reset epoch. The worker
cohort consistently added two peak waiters, but wake p95 changed in opposite
directions across the two executions. All eight jobs completed after each
worker-active wake burst (none unsuccessful; 386 ms to drain). The results do
not show a consistent material wake-latency increase. The comparison was
sequential with control always first, so warm-up/order effects remain possible.
It is not production evidence; no worker scheduling, pool-size, or
acquisition-limit change is justified by these results.

Pool waiter counts measure database checkouts, not HTTP requests. A request
can briefly hold more than one checkout, so waiter totals need not match the
number of requests. The safety properties remain asserted: requests succeed,
none hit the 900 ms acquisition bound, and waiters return to zero.

### Concurrent recovery while draining larger backlogs

Each row is one local run with 12 stale-device recovery requests overlapping
the job drain. The latency values are p50 / p95 / p99; for 12 requests, p99 is
the maximum sample.

| Queued jobs | Completed / unsuccessful | Drain time | Recovery latency p50 / p95 / p99 | Peak pool waiters | Waiters at drain / after requests |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | 32 / 0 | 1.52 s | 26.6 / 34.7 / 34.7 ms | 4 | 0 / 0 |
| 64 | 64 / 0 | 3.12 s | 29.0 / 38.4 / 38.4 ms | 4 | 0 / 0 |
| 128 | 128 / 0 | 6.34 s | 31.4 / 38.1 / 38.1 ms | 1 | 0 / 0 |

The complete sample is in the generated metrics file.

## Local synthetic evidence versus production guarantees

What this run shows (local, synthetic, one run on a shared development
container):

- Two executions of the matched 30-device wake comparison complete without
  errors or acquisition timeouts on a single API process with a 10-connection
  pool.
- Background work was observable separately from foreground sync: nine
  to eleven background-job checkouts versus 30 foreground-sync checkouts in
  the worker-active wake cohorts.
- The worker completed all eight queued jobs in both runs; the comparison did
  not show a consistent wake-latency increase, though peak waiters rose by two.
- Stale writes across a reset are rejected, and the pool drains afterward.
- Backlogs through 128 jobs drain completely with two workers.

What it does **not** show:

- Production capacity. The historical production telemetry (pool waits with
  a ~57 s outbox acquisition and a ~38 s event-loop stall) had no established
  root cause; nothing here reproduces or rules out that incident.
- Behavior on the deployed machine size, a remote database, real network
  latency, more than 30 devices, backlogs above 128, or longer job handlers.
- Any statistical service-level guarantee. Timings vary between runs.

## Practical capacity guidance

For a single API process with a 10-connection pool and worker concurrency 2,
the sweep completed every job through 128. Drain time grew roughly linearly
(1.69 s at 32 to 6.46 s at 128) while recovery-write p95 stayed at or below
140 ms and waiters returned to zero. Treat **30 simultaneous wakes** and
**128 queued jobs** as the largest values measured, not as limits or
guarantees. Repeat the suite at the planned deployment size before relying on
higher numbers. Keep the existing bounded acquisition, worker concurrency,
leases, and retry controls enabled.

The initial load fixture also attempted to change command-owned production
fields through generic sync, which the API correctly rejected. The fixture now
uses scheduled non-operational sync writes and completed synthetic live-run
records; no server validation or authority checks were bypassed.
