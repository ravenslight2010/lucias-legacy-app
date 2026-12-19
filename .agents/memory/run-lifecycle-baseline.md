---
name: Run lifecycle baseline ordering
description: Keep new-run Start intents and automatic tracking aligned with canonical server generations.
---

Persist a newly seeded blank run as an ordinary sync snapshot before sending its Start intent. Keep automatic tracking blocked while Start is pending and until the server's canonical receipt has been adopted.

**Why:** WebKit showed a locally running test case that the server still considered unstarted and marked review-required; repeated auto-track claims and an unconfirmed blank-run baseline appeared in the same failure window.

**How to apply:** Changes to blank-run setup, Start, auto-tracking, or sync retries must preserve this order. Browser checks should confirm the canonical server run has `startedAt` before exercising subsequent lifecycle actions.

A newly created pending run may remain provisional until it has an operational
calculation receipt. Profile-edit tests for that pending run should wait for its
canonical run/profile values, not for the operational badge to become confirmed.

**Why:** Full-browser CI showed that an unstarted run can correctly remain
provisional; waiting for a calculation receipt before editing profile fields
caused the test to fail without exercising the intended profile behavior.

**How to apply:** Use the canonical sync payload as the readiness signal for
pending-run profile tests. Require a started run and its adopted receipt only
when the test proceeds into lifecycle actions or automatic tracking.
