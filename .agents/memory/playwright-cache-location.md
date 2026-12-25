---
name: Playwright browser cache location
description: Verify the configured browser-cache path before removing Playwright files.
---

Playwright browser downloads may live in a workspace cache rather than the home-directory default. Check the configured path and its contents before cleanup; a broad removal can erase browser engines installed by earlier work.

**Why:** A home-directory check missed the workspace cache, and removing that cache also removed pre-existing browser installations.

**How to apply:** Inspect the active Playwright browser path and remove only files created by the current task. If shared browser installations are removed, restore the engines required by the current project before finishing.
