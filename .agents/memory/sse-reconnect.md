---
name: Live sync stream reconnect
description: Why the Run screen can stick on "Offline"/"Reconnecting" and who owns restarting the live sync EventSource.
---
The Run status badge follows the live sync stream's open state, not whether ordinary API calls succeed. Browser offline shows "Offline — local projection"; online-but-stream-not-open shows "Reconnecting — local projection".

A browser EventSource retries a dropped stream on its own only while it stays in CONNECTING. If a retry gets a non-200 (e.g. a proxy error while a phone resumes), it becomes CLOSED permanently and no further requests reach the server, so the badge stayed Offline until a full page reload — even on an empty app with healthy API reads.

A stream can also hang in CONNECTING indefinitely (EventSource has no connect timeout), e.g. after a phone resumes on a changed network. So restarting only CLOSED streams is not enough: the app must also bound how long a visible page waits in CONNECTING and replace the stream itself, and replace a stalled one immediately on foreground/online/pageshow.

**Why:** observed December 2026 on a phone: server logs showed one stream aborted and never re-requested, while `/api/sync/today` kept succeeding; a later report showed reconnected-but-still-Offline with cancelled/timed-out diagnostics.

**How to apply:** when diagnosing a stuck badge, check server logs for whether new `/api/sync/events` requests arrive after a drop before blaming payload size or slow API reads. Chromium's `context.setOffline` does NOT drop an already-open stream, so browser tests must simulate the stall at the EventSource level (wrap the constructor) rather than relying on offline emulation or request routing.

Transport liveness must remain separate from canonical-state adoption and write
acknowledgement. Enable an idle-stream watchdog only after the server advertises
observable heartbeats; old servers' comment-only keepalives are invisible to
JavaScript. A pulse must not update production-state freshness or release
pending writes.

**Why:** an OPEN-but-silent regression showed no reconnect without an error.
Blindly applying an idle deadline to legacy comment-only streams would instead
disconnect healthy idle clients. The recovery must reuse the baseline gate,
not introduce another publish or retry owner.

**How to apply:** emit named transport events independently of database reads,
allow missed pulses before reconnecting, skip hidden-page polling, check
wall-clock age on resume, and close/detach the old source before replacement.
Raw SSE test readers must respect named events just as native `onmessage` does;
matching every `data:` line also consumes transport pulses as state updates.
