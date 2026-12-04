---
name: Server capacity decisions
description: Why pool/timeout tuning is off-limits without production evidence, and how to read pool-waiter counts in load tests.
---
- Do not raise pool size, lengthen the 900 ms acquisition bound, add retries, or purge jobs based on local load tests or historical reports.
  **Why:** the historical production overload (≈57 s outbox acquisition, ≈38 s event-loop stall) has no established root cause; tuning could mask it.
  **How to apply:** require production telemetry from the deployed size before any capacity change; keep local results labelled as synthetic.
- Pool waiters count checkouts, not HTTP requests: one sync recovery request can hold several checkouts, so 30 wakes produced ~52 waiters on a pool of 10.
  **How to apply:** assert success + drain-to-zero; cap waiters relative to request ceiling (2x), not equal to it.
- Upstream fixes from the related repos (wake-sequence continuity, job leases, outbox backoff, readiness gates) were checked and are already in V1; see docs/repository-review.md before re-reviewing branches.
