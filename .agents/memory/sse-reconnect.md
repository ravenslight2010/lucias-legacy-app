---
name: Live sync stream reconnect
description: Why the Run screen can stick on "Offline" and who owns restarting the live sync EventSource.
---
The Run "Offline — local projection" badge follows the live sync stream's open state, not whether ordinary API calls succeed.

A browser EventSource retries a dropped stream on its own only while it stays in CONNECTING. If a retry gets a non-200 (e.g. a proxy error while a phone resumes), it becomes CLOSED permanently and no further requests reach the server, so the badge stayed Offline until a full page reload — even on an empty app with healthy API reads.

**Why:** observed December 2026 on a phone: server logs showed one stream aborted and never re-requested, while `/api/sync/today` kept succeeding.

**How to apply:** the app code must restart a CLOSED stream itself (backoff, plus immediate restart on foreground/online/pageshow). When diagnosing "Offline", check server logs for whether new `/api/sync/events` requests arrive after a drop before blaming payload size or slow API reads.
