---
name: Live sync stream reconnect
description: Why the Run screen can stick on "Offline"/"Reconnecting" and who owns restarting the live sync EventSource.
---
Transport reconnects must preserve an active canonical wake/reset recovery owner.

**Why:** Reopening a stream used to replace the shared synchronization generation while the foreground HTTP pull was in flight. The reply could validate successfully, yet the old owner could no longer release its fence, leaving the UI stuck on “recovering.”

**How to apply:** Test the complete reconnect sequence during wake/reset, not just receipt of an initial stream snapshot. Keep stale-write acknowledgements fenced until the canonical owner finishes.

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

## Silent streams for push-suppression fixtures

When a test needs to suppress server pushes without simulating a disconnection,
use a test EventSource that reaches OPEN, emits `open`, and stays silent. Closing
the native source during construction triggered reconnect recovery and left sync
writes pending in WebKit and hosted Windows Chromium.

**Why:** the wake-speed fixture stalled with a pending sync write when its native
source was closed; hosted Windows Chromium also hit its reconnect watchdog before
writes drained.

**How to apply:** use the quiet-open source in any engine when a test only
suppresses pushes, such as isolating an HTTP wake pull. Reconnect tests must still
exercise a real error/close/replacement path.

A same-scope stream replacement must not supersede an active foreground
recovery owner. Keep its write fence until its canonical adoption succeeds;
explicit identity/date/reset transitions still invalidate obsolete owners.

**Why:** replacing the stream during a successful foreground pull previously
left the UI permanently recovering because its completion no longer owned
the synchronization generation.

**How to apply:** distinguish transport restarts from ownership changes when
coordinating SSE reconnects with wake recovery, and test their overlap.

## Server-owned flags must never be forced locally

A client that sets a server-owned run register (e.g. sauce/applicator stock
"initialized" flags) to a value the server rejected will disagree with every
canonical response. The empty-over-populated heal then treats the local copy
as newer, re-stamps it, and re-pushes forever — each round also re-triggers
factory write-through and Home re-renders (measured ~18 commits/s and ~8 sync
PUTs/s on an idle active run).

**Why:** a rejected first sauce-stock claim returned `sauceStockInitialized:
false`, but the claim-result handler forced `true`. Fixing that single line
took sync PUTs from ~77 to 0 and commits from ~180 to ~26 per 10 s.

**How to apply:** when applying server claim/command results, copy the
server's value for any command-owned field; only force a value when applying
our own unclaimed local mutation. Run the live-run clock profile with a
repush tracer if sync PUTs climb on an idle run.

A rejected first sauce-stock claim can return an older canonical snapshot
that omits the false initialization flag. That omission must remain
uninitialized; it must not enter the local-only optimistic initialization path.

**Why:** the explicit-false case was protected, but a stale response with the
flag absent still alternated false/true in storage and continuously re-pushed
an otherwise unchanged run.

**How to apply:** distinguish server-claimed results from unclaimed local
mutations, including legacy omitted defaults, when applying register flags.
