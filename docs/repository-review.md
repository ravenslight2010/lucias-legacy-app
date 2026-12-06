# Related-repository review for the V1 archive

Reviewed on 2026-12-03. Eight repositories and 139 branch tips were
inventoried, along with each branch's commits ahead of its default branch.
Server reliability was reviewed first. Private V3 test-data fixtures were
listed but not opened or copied.

GitHub base: `https://github.com/ravenslight2010/`

## Sources reviewed

| Repository | Branches and docs examined |
| --- | --- |
| [Production-run-calculator](https://github.com/ravenslight2010/Production-run-calculator) (the V1 upstream) | [`Replit`](https://github.com/ravenslight2010/Production-run-calculator/tree/Replit), [`kimi`](https://github.com/ravenslight2010/Production-run-calculator/tree/kimi), [`kimi-replit-2026-10-27`](https://github.com/ravenslight2010/Production-run-calculator/tree/kimi-replit-2026-10-27), [`cursor/sync-server-startup-9fc9`](https://github.com/ravenslight2010/Production-run-calculator/tree/cursor/sync-server-startup-9fc9), [`fix/main-green-pr-audit`](https://github.com/ravenslight2010/Production-run-calculator/tree/fix/main-green-pr-audit), [`sync/replit-wake-sequence-fix`](https://github.com/ravenslight2010/Production-run-calculator/tree/sync/replit-wake-sequence-fix), plus the Windows, installer, CI and dependabot branches |
| [Lucias-production-assistant-v2](https://github.com/ravenslight2010/Lucias-production-assistant-v2) | [`cursor/fix-sync-server-health-094f`](https://github.com/ravenslight2010/Lucias-production-assistant-v2/tree/cursor/fix-sync-server-health-094f), CI and dependabot branches |
| [Replit-v2-main](https://github.com/ravenslight2010/Replit-v2-main) | `research/v2-server-architecture*` documents (including sanitized production pool telemetry), `docs/sync-convergence-soak.md`, `agents/v3-importer-transfer-sync`, dependabot branches |
| [Production-assistant-v3](https://github.com/ravenslight2010/Production-assistant-v3) | `PORT-STATUS.md`, `docs/readiness.md`, `research/feature-matrix.md`, the approved V3 design |
| Lucias-Production-Assisstant (private) | 22 branches covering V2 import, catalog, warehouse and planning features |
| [local-coding-assistant](https://github.com/ravenslight2010/local-coding-assistant) | 25 branches; a separate desktop tool, not related to this app |
| [lucias-legacy-app](https://github.com/ravenslight2010/lucias-legacy-app) | `main` and one dependabot branch (this repository) |
| Production-assistant-v3-test-data (private) | Inventoried only; contents not read |

Branches with nothing ahead of `main` (for example `feat/pool-delay-telemetry`,
`fix/run-templates-*`, `fix/main-green-deps-and-outbox-idle`) were already
merged and need no action.

## How the upstream server issues were addressed, and whether V1 has the fix

| Upstream fix | Present in V1? |
| --- | --- |
| Pool telemetry: waiters, acquisition time, and per-operation acquisition classes | Yes |
| Bounded database acquisition (900 ms, pool of 10) instead of unbounded waits | Yes |
| Server jobs with leases, heartbeat, timeout and attempt exhaustion; bounded worker concurrency | Yes |
| Outbox drain coalescing with backoff and adaptive idle polling | Yes |
| Per-date server auto-track tick backoff with a preflight skip | Yes |
| Startup readiness gates, `livez`/`readyz`, and startup that does not block on optional work | Yes |
| Foreground wake guard: single-flight recovery, boundary fencing, bounded retries | Yes |
| Wake recovery exception handling and per-run claim-sequence continuity (`sync/replit-wake-sequence-fix`) | Yes. The exception path, its unit test, the preserved coordination sequence, and the e2e sequence assertion are all present |
| Sync convergence soak tests | Yes |

## Adopted in this review

- **Larger wake-storm coverage in the isolated load suite.** The recovery
  scenario now wakes 30 devices instead of 8, and the reset race uses 30
  stale devices. The harness allows 32 concurrent requests. The suite found that
  pool waiters can exceed in-flight requests (52 waiters for 30 requests),
  because one request can hold several pool checkouts. The pool-waiter
  assertion now uses twice the request ceiling. Every request still has to
  succeed and the pool still has to drain to zero. The suite passed 5 of 5
  tests. See
  [`OVERLOAD-TEST-REPORT.md`](../artifacts/api-server/load-tests/OVERLOAD-TEST-REPORT.md).

## Deferred, with reasons

| Item | Reason |
| --- | --- |
| Raising pool size, lengthening the acquisition timeout, adding retries, or purging jobs | The production incident (about 57 s outbox acquisition and a 38 s event-loop stall) has no established root cause. Tuning without production evidence could hide the problem. |
| V2/V3 architecture: a Reserved VM with a separate worker process, plus the V2/V3 importer and warehouse features | These are separate architectures and products. Porting them would change V1 beyond its archive scope. |
| V2 `healthz` fix (Clerk middleware blocked health checks) | Does not apply. V1 has no Clerk, and its health routes are mounted before authentication. |
| Windows installer, LAN self-hosting, local-coding-assistant, CI-only branches | Not part of the Replit-hosted V1 app. |
| Dependabot version bumps | Upgrades are outside this reliability review. Each one would need its own vetting and testing. |
| Production capacity at the deployed size | Needs an approved rehearsal on the deployment target. Local results are not production guarantees. |

## Dependency upgrade review (2026-12-06)

This is a separate, integrated dependency review; it does not change the V1
scope above. The workspace manifests, shared catalog, security/native overrides,
lockfile, Dependabot groups, and pinned GitHub Actions were inventoried together.

### Updated

- Aligned the workspace, the project pnpm launcher, and all CI setup steps on
  pnpm 12.26.0.
- Updated the root TypeScript compiler to 7.0.2, Prettier to 3.10.2, and the
  shared Vitest override and direct workspace pins to 5.1.2.
- Refreshed the shared catalog and direct dependency ranges, including
  TanStack Query, React types, the Vite React plugin, Lucide, Tailwind Merge,
  AI client libraries, Playwright/Axe, Radix UI, React Resizable Panels,
  Recharts, and fast-check. The frozen lockfile includes their compatible
  transitive updates; existing security overrides, minimum release age, and
  native-platform exclusions remain in force.
- Updated `pnpm/action-setup` to v6.1.1 and
  `actions/dependency-review-action` to v5.0.1. The checked-out versions of
  checkout (v7.0.1), setup-node (v7.2.0), upload-artifact (v7.0.2), and CodeQL
  (v4.39.5) were already current and remain pinned by commit SHA.
- Upgraded Vite to 8.4.1. Its default Home chunk measured 932,415 bytes against
  the unchanged 820,000-byte limit. The build now puts the Home form/calendar
  modules in separate static chunks; the Home chunk is 722,459 bytes while the
  authenticated-startup graph remains within its limit at 1,937,080 bytes.
  Home still loads those chunks at startup, and that graph counts them; no
  performance limit or deferred-loading safeguard was relaxed.

### Compatibility constraints

`pnpm outdated --recursive --include-github-actions --long` reports no other
out-of-date dependency ranges or actions. Its only package results are:

| Package | Current | Newer line | Decision |
| --- | --- | --- | --- |
| `@types/node` | 24.19.4 | 26.6.11 | Keep aligned with the Node 24 runtime pinned by the engine and CI. Upgrade the runtime and CI matrix together before moving the type definitions to 26. |
| TypeScript in `@workspace/typescript-api-v6` | 6.0.3 | 7.0.2 | Keep this exact compatibility alias until its remaining TypeScript 6 compiler-API consumer is migrated. The root compiler is already TypeScript 7.0.2. |

One Home boundary test now imports the compatibility API because TypeScript 7
removed `ts.ModuleKind.ESNext`. The API-v6 alias remains an explicit
compatibility boundary, not an unreviewed downgrade.

### Validation evidence

- pnpm 12.26.0 installed the workspace with `--frozen-lockfile`; the high-level
  package audit found no known vulnerabilities. The only outdated inventory
  results are the two documented runtime/API compatibility constraints above.
- The root checks, all library test scripts, API/database tests (194 files,
  2,553 passed, 2 skipped), and the separate sync-convergence suite (11 passed)
  passed. Workspace type checks passed.
- The full calculator suite passed its 150-second guard in 106.7 seconds
  (3,969 passed, 26 skipped). The production build passed all deferred-boundary
  checks and byte budgets: app shell 712,527 / 750,000 bytes, authenticated
  startup 1,937,080 / 2,070,000, Home 722,459 / 820,000, QC first use
  133,684 / 500,000, and HEIC 1,352,103 / 1,400,000.
- Browser-spec syntax passed for all 75 specs. The isolated phone Chromium
  Home-opening run passed five cold openings: 7,880 ms median and 605,195
  JavaScript bytes, under the 10,000 ms and 650,000-byte limits. All six
  deferred Home panels loaded on first use.
- Native Windows and WebKit browser launches could not be completed in this
  Linux workspace. The WebKit binary installed, but Playwright reports missing
  host libraries such as GTK 4 and GStreamer; the GitHub browser job installs
  WebKit with `--with-deps`. The Windows CI workflow remains enabled with its
  existing checks, and the portable Windows-path regressions passed locally.
