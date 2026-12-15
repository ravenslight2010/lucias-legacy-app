---
name: Run lifecycle baseline ordering
description: Keep new-run Start intents and automatic tracking aligned with canonical server generations.
---

Persist a newly seeded blank run as an ordinary sync snapshot before sending its Start intent. Keep automatic tracking blocked while Start is pending and until the server's canonical receipt has been adopted.

**Why:** WebKit showed a locally running test case that the server still considered unstarted and marked review-required; repeated auto-track claims and an unconfirmed blank-run baseline appeared in the same failure window.

**How to apply:** Changes to blank-run setup, Start, auto-tracking, or sync retries must preserve this order. Browser checks should confirm the canonical server run has `startedAt` before exercising subsequent lifecycle actions.
