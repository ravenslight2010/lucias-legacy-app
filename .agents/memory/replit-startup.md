---
name: Replit startup pitfalls
description: Non-obvious runtime behavior encountered while starting this imported archive in Replit.
---

The workspace can have `REPLIT_ENVIRONMENT=production` even though the app is
running in the editor. Only `REPLIT_DEPLOYMENT=1` identifies a Replit app
deployment.

**Why:** Treating the infrastructure variable as an app deployment blocked
legitimate development startup. Replit's documentation confirms the distinction.

**How to apply:** Keep development-command safety guards tied to actual app
deployment markers, not the Replit platform's own environment.

The Nix-provided pnpm can recursively invoke its own automatic version installer
when the imported repository requests a newer package-manager version.

**Why:** The auto-installer repeatedly re-entered pnpm and failed with SIGABRT;
using the pinned pnpm via dlx with automatic version management disabled worked.

**How to apply:** Use the project wrapper for pnpm commands rather than invoking
the Nix pnpm directly inside this workspace.

Successful outer package-manager execution does not establish that nested
test-fixture subprocesses can run in the same environment.

**Why:** The outer pnpm command succeeding did not prove the nested schema-setup
process would work, and the failure misleadingly appeared as skipped database
tests rather than a package-manager setup problem.

**How to apply:** Verify nested schema-setup subprocesses independently before
interpreting a skipped database suite as an application or PostgreSQL failure.
Suites and Playwright webServers that spawn bare `pnpm` hit the auto-installer
recursion; export `npm_config_manage_package_manager_versions=false` and put a
temporary `pnpm` shim first on PATH. The shim must call the Nix-provided pnpm
binary through `dlx pnpm@<packageManager-version>`, not the project wrapper,
which itself calls bare pnpm and would recurse through the shim.
Per-artifact `build` fails with a stale build identity; use the root `build`
script (it runs `prepare:publish` first).

When a Playwright package script needs extra options, passing `-- --list`
through `pnpm run` left the option separator in the executed command here;
Playwright then treated `--list` as a test filter and started its web server.
Put stable Playwright flags in the package script, or invoke the Playwright
binary directly when using discovery-only flags.

When building a temporary checkout under `/tmp`, pnpm refuses a symlinked root
`node_modules` as its task-run-state directory. A real directory with only its
`.pnpm` store linked to the workspace's existing store allowed the isolated
baseline build to complete.

**Why:** the first baseline build stopped with
`ERR_PNPM_UNSAFE_TASK_RUN_STATE_PATH` before compiling the project.

**How to apply:** if an isolated checkout must reuse installed packages, keep
its root `node_modules` as a real directory; link the package store inside it
instead of linking the whole directory.
