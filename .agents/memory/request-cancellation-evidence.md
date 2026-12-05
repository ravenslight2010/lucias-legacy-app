---
name: Request cancellation evidence
description: Interpret short mobile cancellation reports without confusing browser cleanup with failed saves.
---
Very short cancellation reports are not by themselves evidence of a slow server,
failed save, or blocked synchronization. Development React Strict Mode and normal
view cleanup can deliberately cancel reads. Reproduce the owning read's lifecycle
before assigning a cause to a screenshot's incident.

**Why:** mobile reports showed cancellation waits of 1–38 ms while authenticated
API requests succeeded. Component and transport tests reproduced the same
diagnostic shape through startup cleanup and navigation. The incident collector's
sync category alone could label those reports "blocked"; it was not an observation
of the synchronization state machine.

**How to apply:** distinguish explicitly known cleanup from unexplained aborts;
never suppress all AbortErrors, infer success from an unfinished request, or
classify a deadline as cleanup. Preserve real network, timeout, and write failures.
Historical incident records do not prove a failure has recurred after a fix.

Invalidate existing document-read chains at navigation intent, but do not
permanently close the document read scope until the document actually leaves.

**Why:** A cancelled navigation need not emit `pageshow`; closing the whole scope
at `beforeunload` would leave a still-active page unable to read again. Waiting
until page disposal to cancel an existing read can instead produce WebKit's
methodless native transport diagnostic.
An old async configuration pass can also begin its next read after navigation
has already cancelled the preceding request; guarding only active fetches misses
that continuation.
Even a correctly owned abort can emit a methodless native WebKit warning. A
probe installed after app startup cannot prove its method if modules already
captured the original fetch.

**How to apply:** Keep per-request cancellation separate from document lifetime.
Classify only an explicitly owned read cleanup as expected, retain deadlines and
unclassified cancellations, and never attach the document scope to durable writes.
Keep ownership through response-body consumption as well as response headers;
a late canonical body must not be adopted after the document has left.
Capture one navigation generation for the whole async read pass and check it
before each subsequent read. A cancelled navigation may start a fresh pass,
but must not revive the invalidated one.
Install browser probes before app startup. An in-flight native exit warning
needs the exact GET, explicit read-owner cancellation during real navigation,
and the same successful read in a later document; URL/timing alone must never
hide a write, unknown abort, or active-document failure.
