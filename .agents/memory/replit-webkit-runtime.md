---
name: Local Playwright browser runtime
description: Playwright browser launch needs explicit runtime libraries in Replit's Nix container.
---

The Playwright WebKit installer can exit successfully while the browser still lacks runtime libraries. In this Replit Nix workspace, providing the browser's Nix libraries was not enough by itself: the browser also needed Mesa's GLVND EGL vendor configuration and an OpenSSL 3.4 preload for its GIO TLS module. Keep that preload scoped to the browser child; applying it to the Playwright Node process can break Node's different OpenSSL requirement.

The WPE runner needs the `libwpe-fdo` backend. An earlier MiniBrowser launch still failed with `Could not create EGL display: no supported platform available`, even though `/dev/dri` was absent. A minimal Playwright WebKit launch later succeeded in this workspace on 2026-12-21 through the existing Nix launcher, also without `/dev/dri`. On 2026-12-26, focused WebKit tests again failed before their bodies with `browserContext.newPage: Target page, context or browser has been closed`, even after setting the workspace browser-cache path. Treat this as a local browser-launch failure, not an application test result; use hosted WebKit CI for coverage when the launcher still fails.

In the current Replit Nix workspace, the Playwright-managed Chromium browser also closed before a spec started, while the system-wrapped Chromium could run functional browser tests. A system-browser pass helps diagnose application behavior but does not validate the pinned Playwright browser or its screenshot baselines.

In a hidden Git worktree, Playwright may search the worktree's `.cache` and then `$HOME/.cache`, missing the browser already installed in the workspace-level cache. Set `PLAYWRIGHT_BROWSERS_PATH=/home/runner/workspace/.cache/ms-playwright` to reuse that installation; this fixes browser discovery, not a separate EGL launch failure.

**Why:** Browser downloads, shared libraries, graphics initialization, and TLS modules are separate runtime requirements. A successful download or dependency install does not prove a Playwright browser can launch, and system-browser results do not prove pinned-browser screenshot behavior.

**How to apply:** When a Playwright-managed browser fails before test execution in this Nix container, check browser discovery and runtime libraries, then rely on hosted CI for pinned-engine coverage. Use system Chromium only for functional diagnosis, not as a substitute for screenshot verification. For WebKit, check the WPE backend and EGL initialization; pass any OpenSSL preload only through browser launch options. A successful browser launch is not application test coverage; database-backed tests still need disposable PostgreSQL.

Use Playwright's native Linux browser installation (`playwright install --with-deps webkit`) on a supported Linux host instead of treating the Replit Nix container as the only local option. The Nix launcher is selected when Nix libraries are available; ordinary Linux hosts without Nix use Playwright's installed system libraries.
