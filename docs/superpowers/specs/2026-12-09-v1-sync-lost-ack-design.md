# V1 Daily Sync Lost-Acknowledgment Regression

## Goal

Verify that an ordinary daily-sync edit remains recoverable when the server
commits the write but the browser loses the response and reloads. Preserve the
existing offline-editing protocol and its stale-write, reset, tombstone, and
pending-intent protections.

## Current evidence

V1 already tests pending-intent persistence, retry after temporary failure,
stale-base rebase, offline peer wake/reload, deletion tombstones, reset epochs,
and a lost acknowledgment for the separate schedule-move command. The daily
sync browser suite does not currently exercise a committed ordinary PUT whose
response is lost before reload.

## Approach

Extend the existing V1 sync-convergence browser suite with one isolated,
deterministic scenario:

1. Sign in with the existing disposable browser fixture and establish a
   canonical daily-sync baseline.
2. Intercept one ordinary daily-sync PUT, let the real API commit it, then
   abort the browser response.
3. Confirm the client does not report the write as acknowledged while the
   response is missing.
4. Reload and allow the existing canonical-read and pending-intent recovery
   paths to run.
5. Verify the server and reloaded client converge on the committed edit, no
   stale snapshot overwrites it, and recovery does not leave a false pending
   acknowledgment.

Use unique test data and the existing disposable-database/browser setup. Do not
change production sync code unless the test reproduces a product defect. Do not
weaken reset, tombstone, stale-write, or pending-intent safeguards.

## Verification

Run the focused browser test and the relevant V1 sync API integration coverage.
If the test exposes a defect, make only the smallest supported correction and
run the sync invariant checks before opening a separate PR. If no defect is
reproduced, submit test evidence and a concise V1 memory note only.

## Boundaries

- No V2/V3 protocol replacement, schema change, production-data access, capacity
  tuning, or CI-workflow repair.
- Distinguish transport connectivity, server-accepted canonical state,
  acknowledgment of a pending local write, and peer convergence in assertions
  and reporting.
