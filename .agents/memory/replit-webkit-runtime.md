---
name: Local WebKit runtime setup
description: Playwright WebKit needs explicit Nix library, graphics, and TLS setup in Replit.
---

The Playwright WebKit installer can exit successfully while the browser still lacks runtime libraries. In this Replit Nix workspace, providing the browser's Nix libraries was not enough by itself: the browser also needed Mesa's GLVND EGL vendor configuration and an OpenSSL 3.4 preload for its GIO TLS module. Keep that preload scoped to the browser child; applying it to the Playwright Node process can break Node's different OpenSSL requirement.

The WPE runner needs the `libwpe-fdo` backend. Results have varied in this
container: a minimal Playwright WebKit launch succeeded through the Nix launcher
on 2026-12-21 despite no `/dev/dri` device, while another attempt exited before
page load with `Could not create EGL display: no supported platform available`.
Do not infer that WebKit can or cannot run from an earlier attempt or the device
listing; retest the current launcher.

**Why:** Browser downloads, shared libraries, graphics initialization, and TLS
modules are separate runtime requirements. A successful install does not prove
WebKit can launch, and an EGL failure can reflect a container limitation rather
than a missing browser package.

**How to apply:** When WebKit fails before test execution, inspect the WPE
backend, missing shared libraries, and EGL initialization. Pass any OpenSSL
preload only through browser launch options. A successful minimal launch is
local-runtime evidence, not application test coverage; browser tests still
require their disposable PostgreSQL setup. On a supported Linux host, use
Playwright's native browser installation instead of treating the Replit Nix
container as the only local option. If the current launcher still cannot find
an EGL platform, report that blocker and rely on CI results as separate
evidence.
