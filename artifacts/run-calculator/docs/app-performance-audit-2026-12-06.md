# App performance audit — December 6, 2026

## Finding and selected user-visible cost

The selected path was a cold signed-out landing on a narrow phone profile. The
landing became visible at a 5,610 ms median across five samples before the
change, with 236,296 JavaScript transfer bytes and 33 JavaScript resources.
This is a simulated Chromium profile at 390×844, 400 ms network latency, and
500 Kbps; `/api/me` returned a mocked 401, diagnostic incident ingestion
returned 204, the service worker was blocked, and Google Fonts requests were
aborted so external font networking did not contaminate the comparison. It is
a local browser result, not a real-phone or production measurement.

The app eagerly included the account form module although the initial landing
does not render those forms. The narrow, low-risk optimization was to make the
sign-in, sign-up, invitation, and password-reset routes load that shared module
only after an account route is selected. The production manifest now guards
that boundary, and the browser check verifies the landing does not request the
chunk before sign-in intent and that the sign-in page still loads afterward.

## Matched before/after evidence

Both builds used the root production build path, the same lockfile, and
unchanged bundle limits. The pre-change build came from the repository baseline;
the post-change build contains only the auth-route split. The browser profile
used five fresh contexts with cache disabled for every sample, identical mocked
API responses, and identical network conditions. The post-change values come
from `test:e2e:auth-route-startup`.

| Measure | Before | After | Change |
| --- | ---: | ---: | ---: |
| App-shell static JavaScript | 712,527 bytes | 697,517 bytes | -15,010 bytes |
| Authenticated-startup static JavaScript | 1,939,840 bytes | 1,926,702 bytes | -13,138 bytes |
| Home chunk | 725,219 bytes | 725,487 bytes | +268 bytes of build variation |
| JavaScript transfer, 5 samples | 236,296 bytes each | 232,786 bytes each | -3,510 bytes (1.48%) |
| Browser load-event median (range) | 5,528 ms (5,523–5,604) | 5,492 ms (5,476–5,498) | -36 ms median |
| Landing-visible median (range) | 5,610 ms (5,592–5,744) | 5,578 ms (5,549–5,596) | -32 ms median |
| JavaScript resources before landing | 33 each | 33 each | no change |

The timing shifts are small relative to the network profile, with only five
sequential samples per build; they do not establish a stable latency gain. The
reproducible evidence is the 3.51 KB (1.48%) transfer reduction. The byte saving
is modest in transfer terms, but the raw-byte reduction frees about 40% of the
app-shell budget headroom that existed before the change. No extra startup or
Home behavior was moved to pursue a larger, speculative change. All app-shell,
authenticated-startup, Home, QC first-use, and HEIC budgets remain unchanged
and pass.

## Current client and API evidence

The post-change production bundle measures:

| Client graph | Current bytes | Budget | Headroom |
| --- | ---: | ---: | ---: |
| App-shell static graph | 697,517 | 750,000 | 52,483 |
| Authenticated-startup static graph | 1,926,702 | 2,070,000 | 143,298 |
| Home chunk | 725,487 | 820,000 | 94,513 |
| QC first-use graph | 133,775 | 500,000 | 366,225 |
| HEIC converter graph | 1,352,103 | 1,400,000 | 47,897 |

The latest existing phone Home-opening run remains five cold samples with a
7,880 ms median and 605,195 transferred JavaScript bytes, under its 10,000 ms
and 650,000-byte limits. That evidence predates this audit's auth-only change;
Home was not re-profiled because no new Home regression was measured. The
current Home bundle remains within its raw-byte limit, with about 11.5%
headroom.

The API isolated load suite was also rerun. All five tests passed with zero
assertion failures. Its synthetic recovery workload recorded 564 request
samples at p50/p95/p99 of 89.9/283.9/335.1 ms, 22 maximum pool waiters, and
zero waiters at drain. The isolated reset-race workload recorded 65 requests,
121.6 ms p95, 20 peak waiters, and zero waiters at drain. The harness used a
disposable local PostgreSQL database, a 10-connection pool, up to 30 concurrent
requests, and simulated device/job activity. These results characterize only
that local workload; they are not production capacity, SLO, or production
latency evidence.

The historical production report still describes roughly 57 seconds waiting
for an outbox database acquisition and a roughly 38-second event-loop stall,
without an established root cause. Current synthetic results do not diagnose
or rule out that incident. No pool size, acquisition timeout, retry, or worker
capacity was changed.

## Prioritized opportunities and evidence gaps

1. **Signed-out and account-route startup — addressed narrowly.** Keep
   account-form code out of the app shell and verify direct/deep-link account
   routes as well as intent-driven navigation. The current change reduced
   transfer bytes, but a larger latency gain has not been demonstrated.
2. **Authenticated Home — monitor existing limits; do not repeat the prior
   split without a new regression.** The last measured first view is 7.88
   seconds and 605 KB of JavaScript on the specified cold phone profile. The
   current Home bundle is below budget. A fresh phone run is useful after a
   material Home or dependency change, not as a duplicate of the completed
   opening work.
3. **API incident — production diagnosis is the highest-value unresolved
   server opportunity.** The isolated suite passes and drains, but it is not
   evidence about the deployed machine or remote database. Before capacity
   tuning, the missing evidence is privacy-approved production timing by
   operation, database acquisition and query durations, event-loop delay, and
   deployment-size context. Collecting new production telemetry requires a
   separate product/privacy decision.
4. **Large optional features — retain current deferral.** QC intelligence and
   HEIC conversion remain sizable, but both are requested only for their
   respective workflows. The existing feature budgets pass; no evidence
   supports moving them into the initial graph or changing their limits.

## Validation

- Root production build, including source identity sealing and workbook/Home
  deferred boundaries.
- Client bundle budget and boundary unit tests.
- Focused auth form, performance diagnostic, Home performance, and warehouse
  grouping tests: 63 tests passed.
- Auth-route cold-start browser check: five matched cold samples; deferred
  sign-in chunk loads after the Sign in action.
- Full browser-spec syntax validation: 76 files passed.
- Calculator typecheck completed.
- Isolated API load suite: five tests passed.

The audit did not deploy the app, read production records, or collect production
telemetry.
