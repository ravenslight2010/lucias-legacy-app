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
overlap. It captures a matched 30-device wake comparison with eight queued
jobs, then repeats the comparison with 32, 64, and 128 queued jobs. For each
backlog, the control and worker-active cohorts use the same device snapshots,
queued jobs, and reset epoch. Each cohort records foreground-sync and
background-job checkouts, wake latency, peak pool waiters, and job completion
counts.

The burst combines:

- 30 wake reads plus 12 concurrent stale-snapshot recovery writes
- 30 valid-epoch stale-snapshot writes followed by 30 serial rebased writes
- 4 synthetic import previews and 1 reviewed import apply
- 8 queued server jobs: 4 scheduled evaluations and 4 mutation compactions
- A worker concurrency of 2
- A database pool maximum of 10
- At most 32 concurrent HTTP requests from the harness
- Additional matched 30-device wake cohorts at 32, 64, and 128 queued jobs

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
| Overall recovery request latency, p50 / p95 / p99 | 34.3 / 103.0 / 116.7 ms |
| Maximum overall recovery request latency | 117.9 ms |
| Peak in-flight HTTP requests | 30 |
| Peak database pool waiters during recovery | 22 |
| Database pool waiters after recovery | 0 |
| Recovery-burst event-loop delay, p50 / p95 / p99 / max | 10.1 / 13.9 / 18.9 / 24.7 ms |
| Overall event-loop delay, p50 / p95 / p99 / max | 20 / 25 / 30 / 45 ms |
| Background jobs completed / unsuccessful | 8 / 0 |
| Primary-scenario queue / drain time | 8 jobs / 2.04 s |
| Valid-epoch stale-snapshot PUTs / foreground-sync checkouts per request | 30 / 1 |
| Reset race: stale writes rejected / p95 / peak waiters / waiters at drain | 32 / 49.8 ms / 20 / 0 |
| Readiness p95 across two API processes | 141.8 ms |
| Readiness pool waiters at drain | 0 |
| Test assertion failures | 0 |

### Matched wake comparison with eight queued jobs

| Cohort | Wake p95 | Background-job checkouts | Foreground-sync checkouts | Peak waiters | Jobs completed during wakes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Worker stopped | 116.8 ms | 0 | 30 | 20 | 0 |
| Worker active | 52.1 ms | 11 | 30 | 22 | 0 |

Both cohorts used the same eight queued jobs and reset epoch. This one local
run is descriptive only; control always ran first, so warm-up and order effects
remain possible. The jobs completed after the wake cohort finished.

### Matched 30-device wakes with larger backlogs

The two rows for each backlog use the same queue and the same 30 snapshots.
Latency is p50 / p95 / p99. “Completed before / during / after” counts successful
jobs by the end of each wake window and, for the worker-active cohort, after
the queue drained.

| Queued jobs | Worker | Foreground-sync checkouts | Background-job checkouts | Wake latency p50 / p95 / p99 | Peak waiters | Completed before / during / after | Unsuccessful after drain | Waiters after drain |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | Stopped | 30 | 0 | 37.1 / 51.0 / 51.3 ms | 20 | 0 / 0 / 0 | 0 | 0 |
| 32 | Active | 30 | 11 | 34.7 / 54.1 / 54.2 ms | 22 | 0 / 0 / 32 | 0 | 0 |
| 64 | Stopped | 30 | 0 | 30.3 / 42.6 / 42.7 ms | 20 | 0 / 0 / 0 | 0 | 0 |
| 64 | Active | 30 | 11 | 28.6 / 46.6 / 46.7 ms | 22 | 0 / 0 / 64 | 0 | 0 |
| 128 | Stopped | 30 | 0 | 32.7 / 45.0 / 45.1 ms | 20 | 0 / 0 / 0 | 0 | 0 |
| 128 | Active | 30 | 11 | 40.2 / 58.1 / 58.8 ms | 22 | 0 / 0 / 128 | 0 | 0 |

Checkout totals are operation-class counter deltas during each wake window.
Each cohort recorded 30 foreground-sync checkouts for 30 wake requests.
Every active cohort completed its full backlog with no unsuccessful jobs, and
the pool had no waiters after draining. These single-run local results do not
establish a latency trend or a production capacity limit.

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
| 32 | 32 / 0 | 1.54 s | 27.2 / 35.8 / 35.8 ms | 4 | 0 / 0 |
| 64 | 64 / 0 | 3.14 s | 23.3 / 33.6 / 33.6 ms | 4 | 0 / 0 |
| 128 | 128 / 0 | 6.32 s | 29.5 / 37.0 / 37.0 ms | 1 | 0 / 0 |

The complete sample is in the generated metrics file.

## Local synthetic evidence versus production guarantees

What this run shows (local, synthetic, one run on a shared development
container):

- The matched 30-device wake cohorts completed for 32, 64, and 128 queued jobs
  without request errors or acquisition timeouts on one API process with a
  10-connection pool.
- The worker-active cohorts recorded 11 background-job checkouts and drained
  all queued jobs successfully; peak waiters were 22 versus 20 in the stopped
  cohorts.
- Foreground-sync and background-job counts were recorded separately; all six
  larger-backlog cohorts recorded 30 foreground-sync checkouts for 30 wakes.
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
(1.54 s at 32 to 6.32 s at 128) while recovery-write p95 stayed at or below
38 ms and waiters returned to zero. The wake comparison also completed 30
simultaneous wakes with each backlog size. Treat **30 simultaneous wakes** and
**128 queued jobs** as the largest values measured, not as limits or
guarantees. Repeat the suite at the planned deployment size before relying on
higher numbers. Keep the existing bounded acquisition, worker concurrency,
leases, and retry controls enabled.

The initial load fixture also attempted to change command-owned production
fields through generic sync, which the API correctly rejected. The fixture now
uses scheduled non-operational sync writes and completed synthetic live-run
records; no server validation or authority checks were bypassed.
