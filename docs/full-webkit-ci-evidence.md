# Full-browser Playwright WebKit verification

## Contract and isolation

- Chromium and Playwright WebKit each select the same 248 CI identities:
  247 release cases plus the explicitly CI-only completed-history archive case.
- Each engine has four shards. Discovery guards compare the identity contract,
  the release list, and the union of shard assignments. Missing, unexpected,
  and duplicate cases fail the guard.
- Each GitHub matrix job owns its own PostgreSQL service, API, web server,
  accounts, sessions, reports, and failure artifacts.
- The existing Chromium assertions and focused WebKit lanes are unchanged.
- These are Playwright WebKit engine results, **not physical iPhone/iPad
  Safari evidence**.

## Browser setup

The runner is pinned to Ubuntu 24.04. Browser download caches are keyed by
operating system, architecture, runner image, Node major, dependency lockfile,
and engine group. Fallback restores keep the same platform and lockfile.
Playwright's installer always verifies revisions and installs host dependencies.
Only browser download directories are cached; no database, account, session,
or report state is cached.

The manually dispatched `cold_browser_cache` input bypasses restoration.
Downloaded browser assets are saved immediately after a successful installer
step, independently of later test failures. An ordinary subsequent dispatch
tests warm restoration with fresh disposable data.

Routine CI selects all 29 existing and new lanes. Manual `suite` choices can
select `full-browsers` (all eight Chromium/WebKit full shards) or `webkit` (all
four WebKit full shards) for bounded calibration. The selected engines still
run their complete case inventory and unchanged assertions.

## Measurement status

The starting WebKit weights `19:3:14:14` are inherited from the existing
Chromium Mix Plan partition. They are **not yet WebKit-calibrated**.
Discovery assigns 102, 9, 74, and 63 cases respectively. Case counts are not
duration estimates.

Historical context only: the prior Chromium jobs in
[the existing baseline run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47683114359)
took 15m12s, 23m08s, 12m31s, and 13m54s including setup: 64m45s of
runner time, with a longest shard of 23m08s. Its focused three-case WebKit lane
took 3m14s; that is not a full-WebKit runtime baseline.

The first task-branch attempt was rejected before checkout because GitHub
deprecated the pinned cache action. No browser tests ran and those jobs do not
provide timing or reliability evidence. The retry uses the current
SHA-pinned, MIT-licensed `actions/cache` v6.1.0 restore/save actions.

[The cold-cache verification run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/47703894527)
is collecting the first comparable results. Completion still requires:

1. All Chromium and full-WebKit cases actually attempted, without exclusions,
   new skips, or weakened assertions.
2. WebKit weights calibrated from successful measured case durations, with
   the final assignment rechecked against discovery.
3. A warm-cache run of the final matrix and reported reliability, added
   wall-clock time, and summed runner time.

Raw JSON, HTML, traces, and screenshots remain in per-lane GitHub artifacts
for 14 days. Job summaries distinguish attempted coverage from skipped or
never-started cases, include retry time, and identify cold, compatible-restored,
and exact-hit caches. The summary's discovery command explicitly uses the
list reporter so it cannot overwrite the actual JSON/HTML failure evidence.

## First cold-cache findings

- Chromium shard 2 passed 9/9 cases without skips or retries; browser-test wall
  time was 321.148 seconds.
- Chromium shard 3 reported failures in multi-device reset recovery and the
  narrow-phone update dialog. Chromium shard 4 reported wake/recovery and
  stale-base convergence failures, plus absent screenshot references. These
  results are not a clean baseline for accepting parity or runtime budgets.
- WebKit shard 2 attempted all 9 cases: 7 passed and 2 failed, with no skips or
  retries; browser-test wall time was 336.380 seconds.
- Both WebKit failures expected an injected first-save 503 for Mix Plan, but
  the trace recorded a real successful POST to the API instead. The fixture
  now blocks service workers **only for those two WebKit transport-fault
  cases**, so `page.route` owns the injected response. Chromium's configured
  worker policy, all assertions, and PWA handoff worker coverage are preserved.
  This fixture correction still needs its verification run.
