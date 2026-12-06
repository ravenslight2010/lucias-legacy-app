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
jobs, then repeats the comparison with 32, 64, 128, and 256 queued jobs. For
each backlog, the control and worker-active cohorts use the same device
snapshots, queued jobs, and reset epoch. Each cohort records checkouts by
operation class, wake latency, peak pool waiters, and job completion counts.

The burst combines:

- 30 wake reads plus 12 concurrent stale-snapshot recovery writes
- 30 valid-epoch stale-snapshot writes followed by 30 serial rebased writes
- 4 synthetic import previews and 1 reviewed import apply
- 8 queued server jobs: 4 scheduled evaluations and 4 mutation compactions
- A worker concurrency of 2
- A database pool maximum of 10
- At most 32 concurrent HTTP requests from the harness
- Additional matched 30-device wake cohorts at 32, 64, 128, and 256 queued jobs

After the combined recovery scenario, the isolated workload runs a backlog
sweep at 32, 64, 128, and 256 jobs. Each point queues equal numbers of scheduled
evaluations and mutation compactions, starts the same two-worker loop, and
overlaps 12 stale-device recovery writes. It records the starting and peak
backlog, drain duration, recovery request latency, and pool waiters.

The suite also runs a reset race (30 sleeping devices sending stale writes
across a day reset) and two API processes through readiness probes while
scheduled sync writes are active. The full isolated suite passed all 5 tests.

## Latest measured results

| Measure | Result |
| --- | ---: |
| Overall recovery request latency, p50 / p95 / p99 | 37.0 / 59.9 / 71.3 ms |
| Maximum overall recovery request latency | 75.0 ms |
| Peak in-flight HTTP requests | 30 |
| Peak database pool waiters during recovery | 22 |
| Database pool waiters after recovery | 0 |
| Recovery-burst event-loop delay, p50 / p95 / p99 / max | 10.0 / 12.9 / 16.4 / 39.1 ms |
| Overall event-loop delay, p50 / p95 / p99 / max | 20 / 23 / 30 / 43 ms |
| Background jobs completed / unsuccessful | 8 / 0 |
| Primary-scenario queue / drain time | 8 jobs / 3.79 s |
| Valid-epoch stale-snapshot PUTs / foreground-sync checkouts per request | 30 / 1 |
| Reset race: stale writes rejected / p95 / peak waiters / waiters at drain | 32 / 72.4 ms / 20 / 0 |
| Readiness p95 across two API processes | 148.7 ms |
| Readiness pool waiters at drain | 0 |
| Test assertion failures | 0 |

### Matched wake comparison with eight queued jobs

| Cohort | Wake p95 | Background-job checkouts | Foreground-sync checkouts | Peak waiters | Jobs completed during wakes |
| --- | ---: | ---: | ---: | ---: | ---: |
| Worker stopped | 59.6 ms | 0 | 30 | 20 | 0 |
| Worker active | 56.7 ms | 11 | 30 | 22 | 0 |

Both cohorts used the same eight queued jobs and reset epoch. This one local
run is descriptive only; control always ran first, so warm-up and order effects
remain possible. The jobs completed after the wake cohort finished.

### Matched 30-device wakes with larger backlogs

The two rows for each backlog use the same queue and the same 30 snapshots.
Latency is p50 / p95 / p99. Operation-class counts are foreground-sync /
server-job / all other classes combined; the full per-class counts are saved in
the generated metrics. “Completed before / during / after” counts successful
jobs by the end of each wake window and, for the worker-active cohort, after
the queue drained.

| Queued jobs | Worker | Checkouts: foreground / job / other | Wake latency p50 / p95 / p99 | Peak waiters | Completed before / during / after | Unsuccessful after drain | Waiters after drain |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 32 | Stopped | 30 / 0 / 0 | 36.4 / 49.9 / 50.1 ms | 20 | 0 / 0 / 32 | 0 | 0 |
| 32 | Active | 30 / 11 / 0 | 36.5 / 56.7 / 56.7 ms | 22 | 0 / 0 / 32 | 0 | 0 |
| 64 | Stopped | 30 / 0 / 0 | 33.2 / 44.8 / 45.6 ms | 20 | 0 / 0 / 64 | 0 | 0 |
| 64 | Active | 30 / 11 / 0 | 33.1 / 50.9 / 51.0 ms | 22 | 0 / 0 / 64 | 0 | 0 |
| 128 | Stopped | 30 / 0 / 0 | 36.1 / 46.7 / 47.6 ms | 20 | 0 / 0 / 128 | 0 | 0 |
| 128 | Active | 30 / 11 / 0 | 38.7 / 59.0 / 59.2 ms | 22 | 0 / 0 / 128 | 0 | 0 |
| 256 | Stopped | See repeated measurements below |
| 256 | Active | See repeated measurements below |

Checkout totals are operation-class counter deltas during each wake window.
For stopped cohorts, the post-drain count refers to a separate cleanup drain
after the worker-stopped measurement window.
The earlier one-run 256-job measurement recorded 52 foreground-sync checkouts
for 30 worker-stopped wakes and 30 for worker-active wakes. The repeated
measurements below replace that single-pair sample for assessing observed
variation; they do not establish a latency trend or a production capacity
limit.

### Repeated matched 30-device wakes with 256 queued jobs

The harness ran three matched pairs. Each cohort used 30 of the same sleeping
device snapshots, reset epoch 1, and an equivalent queue of 256 jobs with the
same scheduled-evaluation / mutation-compaction mix. Separate queue IDs let
the worker-active and worker-stopped cohorts run in either order while keeping
each cohort's queue state isolated. The first and third pairs ran worker-stopped
first; the second pair ran worker-active first. Each row reports latency
p50 / p95 / p99 in milliseconds and operation-class checkout deltas ordered as
auto-track / outbox / server-job / health-check / foreground-sync / unknown.
Job outcomes show completed before / during / after the wake window; the last
column records unsuccessful jobs after drain.

| Pair | Cohort order | Worker | Checkouts by operation class | Wake p50 / p95 / p99 | Peak waiters | Jobs completed before / during / after | Queued after wake | Unsuccessful after drain |
| ---: | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | Stopped first | Stopped | 0 / 0 / 0 / 0 / 55 / 0 | 45.1 / 46.9 / 47.0 ms | 20 | 0 / 0 / 256 | 256 | 0 |
| 1 | Stopped first | Active | 0 / 0 / 11 / 0 / 30 / 0 | 43.1 / 57.6 / 57.7 ms | 22 | 0 / 0 / 256 | 0 | 0 |
| 2 | Active first | Active | 0 / 0 / 10 / 0 / 54 / 0 | 42.1 / 45.8 / 46.0 ms | 22 | 0 / 0 / 256 | 0 | 0 |
| 2 | Active first | Stopped | 0 / 0 / 0 / 0 / 57 / 0 | 50.2 / 51.6 / 51.8 ms | 20 | 0 / 0 / 256 | 256 | 0 |
| 3 | Stopped first | Stopped | 0 / 0 / 0 / 0 / 55 / 0 | 38.0 / 41.3 / 41.3 ms | 20 | 0 / 0 / 256 | 256 | 0 |
| 3 | Stopped first | Active | 0 / 0 / 10 / 0 / 30 / 0 | 29.8 / 45.2 / 45.3 ms | 22 | 0 / 0 / 256 | 0 | 0 |

Across these three local pairs, worker-stopped wake p50 ranged from 38.0 to
50.2 ms, p95 from 41.3 to 51.6 ms, and p99 from 41.3 to 51.8 ms. Its
foreground-sync checkout count ranged from 55 to 57, with 20 peak waiters.
Worker-active wake p50 ranged from 29.8 to 43.1 ms, p95 from 45.2 to
57.6 ms, and p99 from 45.3 to 57.7 ms. Its foreground-sync checkouts ranged
from 30 to 54, server-job checkouts from 10 to 11, and peak waiters were 22.
All 256 jobs succeeded after drain in every cohort; no jobs completed during
the 30-request wake windows, and the pool returned to zero waiters.

The sample is small and order is not fully balanced: only one of the three
pairs ran worker-active first. The queue IDs were separate, though queue size,
job mix, snapshots, and reset epoch were matched. These measurements describe
variation in this isolated local test, not an inferred order effect, service
level, production capacity, or production behavior.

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
| 32 | 32 / 0 | 1.53 s | 40.9 / 53.1 / 53.1 ms | 4 | 0 / 0 |
| 64 | 64 / 0 | 3.14 s | 35.5 / 46.9 / 46.9 ms | 4 | 0 / 0 |
| 128 | 128 / 0 | 6.32 s | 30.3 / 37.8 / 37.8 ms | 1 | 0 / 0 |
| 256 | 256 / 0 | 12.73 s | 40.7 / 49.6 / 49.6 ms | 4 | 0 / 0 |

The complete sample is in the generated metrics file.

## Local synthetic evidence versus production guarantees

What this run shows (local, synthetic, one run on a shared development
container):

- The matched 30-device wake cohorts completed for 32, 64, 128, and 256 queued jobs
  without request errors or acquisition timeouts on one API process with a
  10-connection pool.
- Worker-active cohorts recorded 11 background-job checkouts and drained all
  queued jobs successfully; peak waiters were 22 versus 20 in the stopped
  cohorts. The 256-job active cohort completed all 256 jobs.
- Checkout counts were recorded for all six operation classes. The 256-job
  stopped cohort recorded 52 foreground-sync checkouts for 30 wakes; all other
  operation classes were zero in that cohort.
- Stale writes across a reset are rejected, and the pool drains afterward.
- Backlogs through 256 jobs drain completely with two workers.

What it does **not** show:

- Production capacity. The historical production telemetry (pool waits with
  a ~57 s outbox acquisition and a ~38 s event-loop stall) had no established
  root cause; nothing here reproduces or rules out that incident.
- Behavior on the deployed machine size, a remote database, real network
  latency, more than 30 devices, backlogs above 256, or longer job handlers.
- Any statistical service-level guarantee. Timings vary between runs.

## Practical capacity guidance

For a single API process with a 10-connection pool and worker concurrency 2,
the sweep completed every job through 256. Drain time rose from 1.53 s at 32
to 12.73 s at 256; recovery-write p95 remained below 50 ms in this run and
waiters returned to zero. The wake comparison also completed 30 simultaneous
wakes with each backlog size. Treat **30 simultaneous wakes** and **256 queued
jobs** as the largest values measured, not as limits or guarantees. Repeat
the suite at the planned deployment size before relying on higher numbers.
Keep the existing bounded acquisition, worker concurrency, leases, and retry
controls enabled.

The initial load fixture also attempted to change command-owned production
fields through generic sync, which the API correctly rejected. The fixture now
uses scheduled non-operational sync writes and completed synthetic live-run
records; no server validation or authority checks were bypassed.

## Production diagnosis status

On 2026-12-06, the project owner approved reviewing existing production timing
logs. The deployment metadata available to this project reported that no
production deployment is active, so there were no production logs or metrics
to review. No production telemetry was added or enabled during this diagnosis.

The root cause of the historical outbox wait and event-loop stall remains
unknown. The local synthetic results above cannot establish whether the
production delay came from pool acquisition, PostgreSQL query execution,
event-loop work, deployment sizing, or another environmental factor. A
healthy-versus-affected production comparison and deployed instance/database
context could not be obtained. Pool size, acquisition timeout, retries, and
worker settings were left unchanged.
