---
name: Browser test command boundaries
description: Avoid Playwright consuming spec paths as extra project names.
---

Put spec paths before Playwright's project option in focused test commands.

**Why:** The variadic project option consumed following spec paths as additional project names, so valid tests never reached collection.

**How to apply:** Pass spec files first, then configuration, project, and grep options. Use the repository's existing configuration names rather than inventing a release configuration.

Filtered runs of the full release config must replace its full-inventory reporter.

**Why:** The release duration reporter asserts the complete 242-case contract, so a correctly passing focused test still exits with an infrastructure error when the reporter sees only the filtered case.

**How to apply:** Add `--reporter=list` to a filtered diagnostic run using `playwright.config.ts`. This result proves only the selected test, not the complete release lane.

An inherited Playwright configuration does not retain its original file's directory or package module context.

**Why:** A generated configuration outside the frontend package interpreted `.ts` as CommonJS and resolved inherited server commands from the generated directory.

**How to apply:** When a temporary configuration must live outside the package, use an explicit ESM extension and absolute test directories and server working directories.

Parallel browser runs need disjoint output directories, not parent/child output trees.

**Why:** One Playwright run cleaned the parent results directory while another run was retaining its failure evidence underneath it. Separate fixture servers and build directories did not isolate the test reports.

**How to apply:** Give concurrent focused runs independent output roots. Do not infer that a failed run produced no trace until checking whether another runner cleaned its destination.

An installed Playwright WebKit directory is not proof that native WebKit can launch in this Nix workspace.

**Why:** The cached browser and existing Nix wrapper were present, but launch failed because a required system library was unavailable before any application page loaded.

**How to apply:** Treat a loader failure as unavailable local engine verification, not an application regression. Use the existing native GitHub lane as evidence; never relabel Chromium viewport emulation as WebKit or physical-device coverage.

When a release-server browser config uses local servers, set both the browser URL and the fixture API URL to those local servers.

**Why:** The web server can point at its disposable local API while fixture helpers independently fall back to `REPLIT_DEV_DOMAIN`, causing local session tokens to be rejected by the unrelated remote API.

**How to apply:** Set `PLAYWRIGHT_BASE_URL` and `PLAYWRIGHT_API_BASE_URL` together with `RELEASE_BROWSER_LOCAL_SERVERS=1`; keep database-writing suites on an isolated disposable database.

Assertions about canonical HTTP state should bypass the page's service-worker fetch path.

**Why:** A page-level `fetch()` can receive a worker-controlled response instead of the current server record, even when the assertion is intended to prove canonical persistence.

**How to apply:** Use the authenticated `page.request` context for authoritative API reads. Keep page-level fetches when service-worker behavior is part of the scenario, and do not disable workers globally.

Shared browser helpers must preserve the Chromium scroll and assertion behavior already covered by the suite.

**Why:** A custom wheel loop and an added viewport assertion changed a shared recipe helper, caused Chromium shard failures, and still did not establish WebKit viewport parity.

**How to apply:** Compare shared test helpers with the current Chromium baseline before changing them. Keep browser-specific workarounds scoped to proven engine differences and preserve the same outcome assertions.

Viewport screenshots are safer than full-page captures for dynamically sized schedule screens in Playwright WebKit.

**Why:** A full-page capture during a schedule-move regression emitted an uncaught WebKit `ResizeObserver` loop error that the test correctly reported.

**How to apply:** Keep viewport captures for state evidence in this flow; do not suppress the browser error or weaken the page-error assertion.

After a floating menu queues navigation for its close animation, wait for a
destination-only marker before interacting with the new tab. If the destination
is already active, do not queue the same navigation again.

**Why:** A destination panel can already be visible while a duplicate
`requestAnimationFrame` navigation is still pending; that callback can
overwrite a later tab click and make unrelated dialog interactions flaky.

**How to apply:** Browser helpers should first recognize an already-active
destination, then wait on content that appears only after the deferred
navigation finishes before proceeding.

Isolated Git worktrees may not have their own `node_modules`, even when the
primary checkout has the needed tools installed.

**Why:** A focused syntax command failed from a fresh worktree because its
package-local `tsx` path was absent; invoking the shell wrapper with the
primary checkout's executable succeeded.

**How to apply:** Check which checkout owns the installed executable before
installing packages. If using a shared `.bin` wrapper, run it as a shell
command rather than passing the shell script to `node`.

Temporary test files for real package runners should live under the owning
workspace package, even when their output is disposable.

**Why:** Vitest and Playwright resolve their package dependencies from the test
file's location. Fixtures in the operating-system temp directory may not see
workspace dependencies and can fail before the runner writes a report.

**How to apply:** Create a uniquely named temporary directory inside the
package root, point the runner at it, and remove it in a `finally` block.

Factory-wide browser fixtures need unique names and targeted cleanup.

**Why:** Browser cases share a disposable database, and client tombstones can hide a common master-data label seeded by another case.

**How to apply:** Give each seeded master-data item a per-test suffix and delete only those exact rows during suite cleanup.

Every `@focused-only` browser case needs a named automated lane.

**Why:** Full Chromium/WebKit inventory contracts intentionally exclude focused cases, so a tagged test can disappear from the default suite unless a focused CI lane selects it.

**How to apply:** When adding or converting a focused regression, assign its Playwright config and grep/project selection in the CI matrix and keep the skip/lane inventory test aligned.
