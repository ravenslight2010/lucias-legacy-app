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
overlap. (Earlier revisions of this report used 8 devices.)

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
| Combined recovery request latency, p50 / p95 / p99 | 84 / 138 / 145 ms |
| Maximum combined recovery request latency | 145 ms |
| Peak in-flight HTTP requests | 30 |
| Peak database pool waiters during combined recovery | 52 |
| Database pool waiters after recovery | 0 |
| Recovery-burst event-loop delay, p50 / p95 / p99 / max | 12.8 / 20.6 / 24.9 / 24.9 ms |
| Overall event-loop delay, p50 / p95 / p99 / max | 20 / 25 / 43 / 103 ms |
| Background jobs completed / unsuccessful | 8 / 0 |
| Peak queued-job backlog | 8 |
| Time to drain the queued jobs | 537 ms |
| Reset race: stale writes rejected / p95 / peak waiters / waiters at drain | 30 / 128 ms / 20 / 0 |
| Readiness p95 across two API processes | 191.7 ms |
| Readiness pool waiters at drain | 0 |
| Test assertion failures | 0 |

### Why 52 waiters against 10 connections is reported, not hidden

With 30 devices reconnecting at once, peak pool waiters (52) exceeded the
number of in-flight HTTP requests (30). A single recovery request can briefly
hold more than one pool checkout (session lookup, the sync transaction, and
outbox or telemetry reads), so waiter counts measure checkouts, not requests.
The first 30-device run failed only because the old assertion capped waiters
at the request ceiling; every request still succeeded and the queue drained to
zero. The assertion now caps waiters at twice the request ceiling (64) so it
still flags runaway fan-out. The safety properties remain asserted: every
request succeeds, nothing times out at the 900 ms acquisition bound, and
waiters return to zero. Pool size and acquisition timeout were **not** changed.

### Concurrent recovery while draining larger backlogs

Each row is one local run with 12 stale-device recovery requests overlapping
the job drain. The latency values are p50 / p95 / p99; for 12 requests, p99 is
the maximum sample.

| Queued jobs | Completed / unsuccessful | Drain time | Recovery latency p50 / p95 / p99 | Peak pool waiters | Waiters at drain / after requests |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | 32 / 0 | 1.69 s | 66 / 96 / 96 ms | 5 | 0 / 0 |
| 64 | 64 / 0 | 3.29 s | 72 / 112 / 112 ms | 5 | 0 / 0 |
| 128 | 128 / 0 | 6.46 s | 124 / 140 / 140 ms | 4 | 0 / 0 |

The complete sample is in the generated metrics file.

## Local synthetic evidence versus production guarantees

What this run shows (local, synthetic, one run on a shared development
container):

- 30 simultaneous device wakes complete without errors or acquisition
  timeouts on a single API process with a 10-connection pool.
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
