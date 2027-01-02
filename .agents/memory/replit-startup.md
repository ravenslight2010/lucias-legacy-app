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

The Nix-provided pnpm (10.26.1 at the time) recursively invokes its own automatic version
installer when `packageManager` requests a newer major version (such as pnpm 12),
and Replit Publishing runs bare `pnpm install` using the Nix binary directly
without calling `scripts/src/run-project-pnpm.sh`. In addition, pnpm 12 writes a
two-document `pnpm-lock.yaml` (with a leading `packageManagerDependencies`
document) that pnpm 10.26.1 rejects as a broken lockfile.

**Why:** Bare `pnpm` hung in an infinite process-spawn loop until Replit
Publishing failed at package installation, and even with auto-management
disabled, `engines.pnpm >= 12` and the two-document lockfile broke pnpm 10.26.1.

**How to apply:** Keep `manage-package-manager-versions=false` in `.npmrc`,
align `packageManager` with the Nix-provided pnpm (check `pnpm --version`;
10.34 series since late 2026) and keep `pnpm-lock.yaml` single-document so Replit
Publishing's bare `pnpm install` succeeds natively.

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

The locally cached Playwright WebKit binary may fail before test startup because
the Nix environment does not provide `libatk-1.0.so.0`; the pinned GitHub Ubuntu
runner provisions WebKit dependencies through Playwright's installer.

**Why:** A local WebKit launch failed on the missing host library, while the task's
native engine verification is intended to run on the configured GitHub runner.

**How to apply:** Treat this exact launch error as local host setup, not an
application regression; use the pinned CI runner for WebKit verification unless
the local runtime dependencies are explicitly provisioned.

The Replit-provided pnpm can report Node 24 while `node --version` reports 26:
its Nix launcher has a Node 24 shebang. It also stays on the Nix patch release
because `.npmrc` disables version switching (pnpm switches to the exact
`packageManager` pin when enabled; it never floats within a major).

**Why:** The engine warning looks like a project runtime failure or a stale
project pin, but neither project file selects these local binaries.

**How to apply:** Check `node --version` separately. For exact pin parity, opt in
per command as described in `replit.md`; keep the committed default disabled.
