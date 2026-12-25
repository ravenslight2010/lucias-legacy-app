---
name: Local WebKit runtime setup
description: Playwright WebKit needs explicit Nix library, graphics, and TLS setup in Replit.
---

The Playwright WebKit installer can exit successfully while the browser still lacks runtime libraries. In this Replit Nix workspace, providing the browser's Nix libraries was not enough by itself: the browser also needed Mesa's GLVND EGL vendor configuration and an OpenSSL 3.4 preload for its GIO TLS module. Keep that preload scoped to the browser child; applying it to the Playwright Node process can break Node's different OpenSSL requirement.

The WPE runner also needs the `libwpe-fdo` backend. Installing it and scoping the OpenSSL preload to MiniBrowser still did not provide a usable EGL platform in this container: MiniBrowser exited with `Could not create EGL display: no supported platform available`, with no `/dev/dri` device present.

In a hidden Git worktree, Playwright may search the worktree's `.cache` and then `$HOME/.cache`, missing the browser already installed in the workspace-level cache. Set `PLAYWRIGHT_BROWSERS_PATH=/home/runner/workspace/.cache/ms-playwright` to reuse that installation; this finds the browser but does not fix a separate EGL launch failure.

**Why:** Browser downloads, shared libraries, graphics initialization, and TLS modules are separate runtime requirements. A successful download or dependency install does not prove WebKit can launch; an EGL failure can be a container display/device limitation rather than a missing browser package.

**How to apply:** When WebKit fails before test execution, inspect the WPE backend, missing shared libraries, and EGL initialization. Pass any OpenSSL preload only through browser launch options; if no EGL platform is available, report that blocker and rely on CI browser results as separate evidence. A successful minimal launch is local-runtime evidence, not application test coverage.
