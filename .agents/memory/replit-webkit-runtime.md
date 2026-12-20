---
name: Local WebKit runtime gaps
description: Local Playwright WebKit can download successfully but fail to launch because Nix runtime libraries are missing.
---

The Playwright WebKit installer can exit successfully while warning that the host is missing browser dependencies. In this Replit Nix workspace, a focused WebKit launch failed before the test ran because `libatk-1.0.so.0` was unavailable.

**Why:** Browser downloads and host shared libraries are separate requirements; a successful download does not prove the local WebKit binary can launch.

**How to apply:** When WebKit fails before test execution with a missing shared-library error, treat it as a local runtime setup blocker, not an application regression. Use the CI WebKit result as the browser evidence unless the required Nix libraries are provisioned for a local reproduction.
