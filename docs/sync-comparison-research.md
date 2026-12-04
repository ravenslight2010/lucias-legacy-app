# Sync comparison: V1, related apps, and current guidance

Reviewed: 2026-12-04. This is a source-level investigation, not a deployment
diagnosis or a physical-device qualification. No application behavior,
production data, or repository settings were changed for this review.

## Scope and evidence

Queried the connected GitHub account's repositories, inventoried branches in
five related app repositories, and selectively read sync research and relevant
implementation files from their current `main` branches. This does not mean
every branch, application screen, or test was executed.

Repositories:

- `Production-run-calculator`: V1 upstream, historical sync investigations,
  current improvement plan, storage ownership, and SSE/payload research.
- `Replit-v2-main`: V2 architecture, migration research, and WebKit offline
  verification.
- `Lucias-production-assistant-v2`: revision-checked command service with
  transactional receipts and outbox.
- `Production-assistant-v3`: approved design, command service, SQL command
  implementation, conditional read routes, and browser cache/offline handling.
- `Lucias-Production-Assisstant` (private): current application README describing
  revision-checked commands and durable uncertain-write recovery.
- This workspace: current V1 sync route, outbox, pending-intent persistence,
  reconnect coordinator, and status classification.

Private workbook fixtures were not opened. Live apps were not signed into,
remote tests were not run, and production topology was not inspected.

## Main conclusion

Keep V1's existing protocol and strengthen evidence and liveness detection.
There is no evidence here that replacing SSE with WebSockets, installing a
generic sync engine, or migrating V1 to V3 is necessary to solve the reported
recovery problem.

Transport recovery, canonical-state freshness, and write acknowledgement are
different concerns. A successful HTTP read or an OPEN EventSource is not proof
that every pending edit has been acknowledged or that stream delivery is fresh.

## Comparison

| Design | Confirmed source behavior | Tradeoff |
| --- | --- | --- |
| Current V1 | Snapshot-fenced complete and partial writes; protected merge; one-at-a-time/coalesced snapshot publishing; persisted pending work; operational command ledger; transactional outbox; SSE baseline/deltas; wake adoption before publishing | Retains useful offline editing but has more reconciliation paths |
| Lucia V2 | Expected run revision, stable command identity, request-hash checks, receipt lookup, and transactional run update/audit/outbox/receipt | Commands make retry and conflict meaning more explicit |
| Replit V2 research and V3 approved design | Server-owned operations; cached confirmed state read-only offline; reconnect fetches authoritative state | Reduces replay complexity by not offering new offline writes |
| V3 implemented reads | ETag/304 conditional run reads, with a version-first list probe; cached confirmed offline view | Useful fallback/read design, but polling still needs timeout, overlap, load, and recovery controls |

The products intentionally differ. V3's read-only offline rule is not an
unconditional upgrade for V1: adopting it would remove behavior V1 currently
offers and requires an explicit product decision.

## Research claims that must not be copied as current bugs

The upstream reconnect-causality research described an earlier complete-write
lost-update risk. Current local V1 code now validates the complete write's
`baseSnapshotId` under lock and returns a complete no-write fallback on mismatch.
It also advances the ordinary canonical revision when canonical data changes.
Therefore the old claim that all complete writes lack causal protection is
stale for this workspace.

Similarly, older SSE research described process-local-only delivery. Current
V1 has a durable PostgreSQL sync outbox with transaction-linked notification and
draining. Cross-process delivery must be verified against that implementation,
not treated as absent based on the earlier research.

These source observations do not establish which build is published.

## Prioritized findings

### 1. Test the OPEN-but-silent stream case

The reconnect coordinator bounds CONNECTING and restarts CLOSED streams.
Its watchdog explicitly leaves OPEN streams alone. No application-level
last-frame freshness watchdog was found in that coordinator.

A dropped/black-holed connection can potentially remain OPEN until the
browser's transport detects failure. This is a source-level gap to reproduce,
not a confirmed explanation of the original phone report.

The server's default heartbeat interval is 15 seconds, but on idle paths it
can send an SSE comment. Native EventSource discards comments: they cannot
update a JavaScript `onmessage` timestamp.

Recommended experiment:

1. Establish a healthy stream and baseline.
2. Stop delivery without firing `error` or changing readyState from OPEN.
3. Verify the client eventually signals stale/recovering state, performs a
   bounded canonical read, and replaces the stream without overlapping streams.
4. Verify pending writes still wait for trusted baseline adoption.
5. Repeat with background/resume, no active run, and an active run.

If this is implemented, use an observable lightweight heartbeat or equivalent
bounded freshness probe. Distinguish transport activity from accepted canonical
state and from pending-write acknowledgement. Choose a grace interval relative
to the actual heartbeat and measured scheduling delays, not an arbitrary short
timeout.

### 2. Bound slow-client buffering

The reviewed server broadcast paths call `res.write()` without using its
boolean backpressure result. Node can queue writes in memory for a slow client.
This is a scaling risk, not proof of current memory pressure.

Test a slow consumer during sustained updates; measure buffered bytes and
memory. Consider coalescing to a current complete snapshot or disconnecting and
requiring canonical recovery after a bounded threshold. Do not silently discard
dependent partial frames while continuing to advance a peer's assumed baseline.

### 3. Prove uncertain outcomes and convergence end to end

V1 already implements important safeguards; these should be preserved, not
recreated under another protocol:

- Stable operation identity for retryable commands.
- Canonical adoption before clearing pending work.
- Reset/generation/scope fencing.
- Complete recovery after a stale delta base.
- Tombstones, blank protection, and separate packaging/operational ownership.

The most valuable failure matrix includes a committed write whose response is
lost, browser termination before local acknowledgement, two conflicting
devices, a future-skewed stale complete write, repeated network flaps,
mid-recovery reset, and reconnect to another API process. Acceptance should mean
no duplicate side effects, no lost pending intent, and eventual canonical
convergence—not merely a green connection indicator.

### 4. Measure before changing delivery format or capacity

Measure complete/partial/fallback counts and bytes, baseline adoption latency,
last accepted canonical update age, pending count/oldest age, recovery duration,
and duplicate/conflict outcomes. Keep payloads, recipes, session data, and
personal identifiers out of telemetry.

The server heartbeat also reads state per connection; measure its aggregate
database cost before shortening cadence or increasing device counts. Existing
outbox, pool bounds, backoff, and generation protections must remain in place.

Do not infer proxy buffering, serving-instance count, or production capacity
from source alone.

## External checks and implications

- WHATWG defines EventSource reconnect behavior and Last-Event-ID, but it does
  not promise a bounded application recovery time. A newly created EventSource
  is not a durable replay protocol by itself. Keep complete baseline recovery.
- MDN confirms SSE comments keep connections alive but are ignored as events.
  A browser-visible liveness watchdog cannot rely on comments alone.
- Android's official offline-first guidance treats queued writes, retries,
  versioning, and conflict resolution as explicit design choices. Its native
  WorkManager recommendations are not directly applicable to a browser PWA.
- AWS's idempotency guidance supports stable caller-generated request IDs,
  atomic receipt/effect persistence, and rejecting the same ID with a different
  intent. A timeout alone does not prove a write failed.
- MDN's compatibility table shows Background Sync is not supported by Safari
  or iOS Safari. It can be an enhancement, not the sole iPhone recovery path.

## Sources

Repository sources:

- [V1 sync deep dive](https://github.com/ravenslight2010/Production-run-calculator/blob/main/docs/sync-deep-dive-2026-09-19.md)
- [V1 current improvements plan](https://github.com/ravenslight2010/Production-run-calculator/blob/main/docs/sync-system-improvements-plan.md)
- [Historical causality research](https://github.com/ravenslight2010/Production-run-calculator/blob/main/research/reconnect-causality-research.md)
- [Storage/sync ownership](https://github.com/ravenslight2010/Production-run-calculator/blob/main/docs/storage-sync-ownership.md)
- [Historical SSE deployment research](https://github.com/ravenslight2010/Production-run-calculator/blob/main/research/sse-deployment-research.md)
- [Payload measurement research](https://github.com/ravenslight2010/Production-run-calculator/blob/main/research/sync-payload-research.md)
- [V2 WebKit/offline evidence](https://github.com/ravenslight2010/Replit-v2-main/blob/main/v2/research/webkit-station-offline-validation.md)
- [V2 command implementation](https://github.com/ravenslight2010/Lucias-production-assistant-v2/blob/main/artifacts/api-server/src/lib/run-command-service.ts)
- [Approved V3 design](https://github.com/ravenslight2010/Production-assistant-v3/blob/main/research/decisions/approved-v3-design.md)
- [V3 command SQL](https://github.com/ravenslight2010/Production-assistant-v3/blob/main/db/0017-run-operations.sql)
- [V3 conditional read API](https://github.com/ravenslight2010/Production-assistant-v3/blob/main/server/run-api.mjs)
- [V3 client](https://github.com/ravenslight2010/Production-assistant-v3/blob/main/web/app.js)

Fresh external references:

- [WHATWG Server-sent events](https://html.spec.whatwg.org/multipage/server-sent-events.html)
- [MDN Using SSE](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)
- [Android offline-first architecture](https://developer.android.com/topic/architecture/data-layer/offline-first)
- [AWS Making retries safe with idempotent APIs](https://aws.amazon.com/builders-library/making-retries-safe-with-idempotent-APIs/)
- [MDN Background Synchronization API](https://developer.mozilla.org/en-US/docs/Web/API/Background_Synchronization_API)

Current local evidence:

- `artifacts/api-server/src/routes/sync.ts`
- `artifacts/api-server/src/lib/syncOutbox.ts`
- `artifacts/run-calculator/src/hooks/useHomeSyncCoordination.ts`
- `artifacts/run-calculator/src/syncPendingIntent.ts`
- `artifacts/run-calculator/src/syncRetry.ts`
- `artifacts/run-calculator/src/operationalState.ts`

No new automated tests were run for this read-only application investigation.
Historical test counts in upstream documents are not current verification.

## Subsequent implementation trial

The approved follow-through reproduced the OPEN-but-silent failure in a
regression test, then added a named transport heartbeat and a client watchdog.
With the default 15-second heartbeat, 45 seconds without stream activity causes
the old connection to close before replacement. Foreground resume also checks
wall-clock silence. The watchdog is enabled only after the server advertises
the heartbeat, preserving compatibility with older comment-only keepalives.

Transport pulses neither acknowledge writes nor adopt canonical production
state. Recovery uses the existing recovery owner and baseline gate; pending
publish requests remain blocked until canonical state is accepted. The pulse
adds no database queries.

Verification for this trial:

- Client suite: 3,944 passed, 26 existing skipped tests.
- Heartbeat contract: 16 passed.
- Server sync integration: 223 passed.
- Dedicated disposable-database sync convergence suite: 11 passed.
- Phone-sized Chromium recovery cases: 3 passed. The OPEN-but-silent case used
  real server heartbeats, then suppressed delivery without an error; automatic
  recovery took 45,221 ms, leaving one live connection. The connecting-stall
  and foreground-resume cases also passed.
- Frontend/API typechecks and production build passed.

This is browser emulation, not physical-phone/Safari qualification or proof
against every production proxy failure. No production deployment or production
data changes were performed.
