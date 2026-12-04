---
name: Server capacity decisions
description: Why pool/timeout tuning is off-limits without production evidence, and how to read pool-waiter counts in load tests.
---
- Do not raise pool size, lengthen the 900 ms acquisition bound, add retries, or purge jobs based on local load tests or historical reports.
  **Why:** the historical production overload (≈57 s outbox acquisition, ≈38 s event-loop stall) has no established root cause; tuning could mask it.
  **How to apply:** require production telemetry from the deployed size before any capacity change; keep local results labelled as synthetic.
- Pool waiters count checkouts, not HTTP requests; measure wake checkouts by operation class and keep the isolated wake-burst cap at the request ceiling.
  **Why:** a 256-job synthetic wake comparison recorded 52 foreground-sync checkouts for 30 worker-stopped wakes, while the matched worker-active cohort recorded 30; exact per-request counts are not a safe blanket assertion.
  **How to apply:** retain operation-class deltas for each cohort, report unexpected differences without assuming they establish production behavior, require a drained queue, and keep synthetic limits distinct from production capacity evidence.
- A worker loop's `stop()` is not an awaitable drain; its current `runOnce()` calls may still complete after the timer stops.
  **Why:** late worker checkouts or job completions can leak into a supposedly worker-off measurement cohort.
  **How to apply:** for isolated comparisons that need a strict boundary, use bounded worker calls that are awaited through queue completion rather than stopping a polling timer mid-flight.
- Upstream fixes from the related repos (wake-sequence continuity, job leases, outbox backoff, readiness gates) were checked and are already in V1; see docs/repository-review.md before re-reviewing branches.
