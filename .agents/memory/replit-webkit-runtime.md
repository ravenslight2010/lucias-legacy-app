---
name: Local WebKit runtime setup
description: Playwright WebKit needs explicit Nix library, graphics, and TLS setup in Replit.
---

The Playwright WebKit installer can exit successfully while the browser still lacks runtime libraries. In this Replit Nix workspace, providing the browser's Nix libraries was not enough by itself: the browser also needed Mesa's GLVND EGL vendor configuration and an OpenSSL 3.4 preload for its GIO TLS module. Keep that preload scoped to the browser child; applying it to the Playwright Node process can break Node's different OpenSSL requirement.

Replit may inherit `__EGL_VENDOR_LIBRARY_FILENAMES` pointing to a Mesa build that does not match the libraries selected for the Nix WebKit runtime. The browser can connect and then exit on its first page with `Could not create EGL display: no supported platform available`. Prefer the Mesa vendor config registered under the runtime's `XDG_DATA_DIRS` before falling back to the inherited setting.

**Why:** GLVND's vendor JSON selects an EGL implementation independently of `LD_LIBRARY_PATH`; a valid config can still load an incompatible Mesa build.

**How to apply:** When the WPE process exits on first page creation, compare the vendor JSON's Mesa path with the runtime libraries. Select the matching JSON from `XDG_DATA_DIRS` for the browser child.

Earlier attempts also found that the WPE runner needs the `libwpe-fdo` backend and can fail before page load with `Could not create EGL display: no supported platform available`. However, a minimal Playwright WebKit launch succeeded in this workspace on 2026-12-21 through the existing Nix launcher, despite `/dev/dri` being absent. Do not infer that WebKit cannot run from the device listing or an earlier launch failure; retest the current launcher.

**Why:** Browser downloads, shared libraries, graphics initialization, and TLS modules are separate runtime requirements. A successful download or dependency install does not prove WebKit can launch, and an earlier EGL failure may not describe the current runtime.

**How to apply:** When WebKit fails before test execution, inspect the WPE backend, missing shared libraries, and EGL initialization. Pass any OpenSSL preload only through browser launch options. A successful minimal launch is local-runtime evidence, not application test coverage; the database-backed browser test still needs its disposable PostgreSQL setup.

Use Playwright's native Linux browser installation (`playwright install --with-deps webkit`) on a supported Linux host instead of treating the Replit Nix container as the only local option. The Nix launcher is selected when Nix libraries are available; ordinary Linux hosts without Nix use Playwright's installed system libraries.
