# CI runtime findings

**Observed:** December 25, 2026  
**Scope:** GitHub Actions runtime after the browser-cache and measured-sharding work.

## Run evidence

Wall time is measured from the workflow run's `created_at` to its final
`updated_at`. Job times come from GitHub's job and step timestamps.

| Run | Ref and result | Workflow wall time | Relevant timing |
| --- | --- | ---: | --- |
| [Main #253](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/50705191400) | `main`, success, Dec 21 | 75m 31s | 33 browser lanes; longest browser job was Sync recovery at 24m 01s. The Linux workspace job took 11m 54s. |
| [Main #296](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/51161460521) | `main`, failure, Dec 22 | 99m 25s | 33 browser lanes; WebKit shard 1 took 65m, including 44m 02s in browser/system-dependency installation. The accessibility lane failed. |
| [PR #388](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/51635119634) | Task 171 branch, failure, Dec 24 | 80m 49s | 37 browser lanes; three browser lanes failed. The longest lane took 23m 27s. Linux workspace tests took 9m 05s, including 5m 03s for API unit and database integration tests. |
| [Main #414](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/51727880166) | `main`, Dec 25 | In progress when inspected | The current workflow has 37 browser lanes and a four-lane concurrency limit. Its full browser-matrix completion time was not yet available. |

PR run #386 on the same Task 171 branch was cancelled after 50m 52s. The
available run data does not establish why it was cancelled, so it is counted as
spent CI time rather than attributed to a particular workflow change.

## Cache and setup interpretation

Main #296 and PR #388 use the same Playwright WebKit cache key, and both job
logs explicitly say that the exact key was found. In the PR run, WebKit
installation and revision verification took 39 seconds. In main #296, the same
step took 44m 02s while the browser test itself took about 19m 55s. Its log
shows Playwright's `--with-deps` path installing Ubuntu packages; this was a
system-dependency setup outlier, not a browser-cache miss.

Main #253 did report an exact browser-cache hit, but it used a different
lockfile hash. It is useful as a successful runtime reference, not as a
same-cache comparison with the later runs. The cold browser smoke is separate
from the normal lanes: in PR #388 it took 45 seconds to install and launch
Chromium and WebKit from an empty browser directory. Cache-hit labels above
come from job logs, not from the cache action merely succeeding.

## Limiting work and decision needed

- The browser matrix controls end-to-end wall time. Its full Chromium and
  WebKit shards take roughly 19–24 minutes each, and the workflow schedules at
  most four lanes at once. Non-browser workspace, API-load, and security jobs
  finish much earlier on the comparable PR run.
- The 44-minute WebKit dependency-install event did not repeat on the PR run
  with the same cache key. There is no evidence for a source-only fix that
  would safely prevent that hosted-runner package-download outlier.
- Raising browser concurrency is the most plausible experiment for reducing
  the matrix wall time, but no completed current-main A/B run establishes its
  benefit or reliability. It would also consume more hosted runners at once.
  This requires owner approval for a bounded higher-concurrency trial and
  permission to compare completed runs on the same ref, test inventory, and
  cache keys.
- The current workspace is based on `d2bb5e5`, while the inspected current
  GitHub `main` run is on `4752946`. That `main` revision has 12 readiness
  gates and 37 browser lanes; this checkout has five gates and 33 lanes.
  Changes to CI should wait until the task workspace is refreshed to the
  current main revision.

No workflow edits were retained. Existing sharding, cache behavior, test
inventory, browser engines, required gates, and failure handling were not
changed.

## Local verification limits

The root `pnpm test` suite passed in this checkout, as did the CI workflow
guard tests and Chromium inventory check. Chromium discovered 241 identities,
each exactly once across four shards. The WebKit inventory check in measured
mode could not complete here: this checkout's calibration manifest expects
Playwright 1.65.2 while its installed package is 1.66.0. The current main
revision already updates that manifest to 1.66.0 and retains 241 cases, but
its corresponding full CI run had not finished when inspected. The WebKit
inventory check in built-in mode did find all 241 identities once; that does
not validate the measured shard assignment.

The local test command also ran under Node 24.24.0 and emitted the repository's
Node >=26 engine warning. Treat it as a passing local baseline, not as a
replacement for the pinned Node 26 CI result.
