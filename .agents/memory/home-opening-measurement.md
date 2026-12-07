---
name: Phone Home opening measurement
description: How to run the slow-phone Home opening measurement and browser suites locally, and what drives the number.
---
On the 400 ms / 500 Kbps phone profile, Home opening time tracks bytes fetched before first view, not render or sync work. Optional warm-ups must wait for `afterHomeOpening`.

**Why:** cutting about 200 KB gzip of early downloads (workbook warm-up) plus a Home split took the median from about 11.7 s to about 8.1 s; earlier sync/render work did not move it.

**How to apply (running locally):**
- `run-isolated-browser-suite.sh` does not exist. Start a throwaway postgres as a background shell task (pg_ctl daemons die between shell calls), push the schema, then run Playwright with `DATABASE_URL`, `STAFF_SIGNUP_CODE`, PG* vars unset, `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH=$(command -v chromium)`, and a pnpm shim on PATH (bare pnpm recurses).
- Configs using `playwright.release-servers.ts` need `RELEASE_BROWSER_LOCAL_SERVERS=1` and `PLAYWRIGHT_API_BASE_URL=http://127.0.0.1:18083`; otherwise they hit the dev domain and fail. Only chromium projects run here (webkit fails to launch).
- These local servers add ports 18083/18084 to `.replit`; revert that before finishing.

React Profiler callbacks are disabled in the ordinary optimized production
build, so a zero-callback result there does not mean the component never
rendered. Use a development React build to count commits, but treat its
`actualDuration` values as diagnostic only; use a profiling-enabled production
build or browser trace for production timing claims.

**Why:** an active-run phone emulation first produced no Profiler samples in the
production bundle, then worked with development React.

**How to apply:** separate commit-count experiments from production latency
measurements, and state clearly which build mode produced each result.

For commit-storm investigations, isolate outbound write responses as well as
client timers; a connected incoming stream does not mean the repeated updates
originate on the server's periodic clock. Compare phases within the same
instrumented run: walking React fibers on every commit materially slows the
profile and changes absolute commit throughput.

**Why:** disabling the local clock left the high-frequency updates largely
intact, while holding outgoing daily-sync writes nearly eliminated them.

**How to apply:** use only disposable test accounts/databases for interruption
experiments, keep ownership and recovery protections in the real app, and
remove temporary React-internal instrumentation after collecting evidence.

Match Playwright's expected browser revision before treating local navigation
protocol failures as fixture or product defects.

**Why:** a lagging Nix system Chromium reported detached-page/reload errors while
the same seven manager journeys passed unchanged in the pinned native CI browser.

**How to apply:** use local system-browser runs diagnostically; reproduce such
failures in the matching native CI engine before changing authentication or
navigation fixtures.

Keep temporary Playwright configs beside the original artifact config, or make
all path-based settings absolute.

**Why:** relocating a generated config changed the bases for setup modules and
web-server working directories, causing several failures before a browser ran.

**How to apply:** prefer the existing configs plus command-line test selectors
for local reproductions instead of copying configs into a generated directory.

Resolve external resource references before comparing Playwright trace bodies.
An empty inline `text` is not evidence of an empty or unchanged request.

**Why:** newer trace archives used `_file` references where older readers
expected `_sha1`; ignoring them made distinct sync payloads look identical.

**How to apply:** support the archive's actual resource-reference format and
check decoded payload keys before drawing conclusions about repeated writes.
