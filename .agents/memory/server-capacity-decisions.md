---
name: Server capacity decisions
description: Why pool/timeout tuning is off-limits without production evidence, and how to read pool-waiter counts in load tests.
---
- Do not raise pool size, lengthen the 900 ms acquisition bound, add retries, or purge jobs based on local load tests or historical reports.
  **Why:** the historical production overload (≈57 s outbox acquisition, ≈38 s event-loop stall) has no established root cause; tuning could mask it.
  **How to apply:** require production telemetry from the deployed size before any capacity change; keep local results labelled as synthetic.
- Pool waiters count checkouts, not HTTP requests; measure wake checkouts by operation class and keep the isolated wake-burst cap at the request ceiling.
  **Why:** reusing one checkout for `/sync/today` reset/day reads reduced 30 wake requests to 30 foreground-sync checkouts and 22 peak waiters in the synthetic 10-connection run.
  **How to apply:** retain the operation-class measurement, assert one foreground checkout per wake, require a drained queue, and keep synthetic limits distinct from production capacity evidence.
- A worker loop's `stop()` is not an awaitable drain; its current `runOnce()` calls may still complete after the timer stops.
  **Why:** late worker checkouts or job completions can leak into a supposedly worker-off measurement cohort.
  **How to apply:** for isolated comparisons that need a strict boundary, use bounded worker calls that are awaited through queue completion rather than stopping a polling timer mid-flight.
- Upstream fixes from the related repos (wake-sequence continuity, job leases, outbox backoff, readiness gates) were checked and are already in V1; see docs/repository-review.md before re-reviewing branches.
