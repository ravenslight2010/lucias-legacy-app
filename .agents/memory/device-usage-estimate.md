---
name: Device usage estimate
description: User-supplied device-use estimate for prioritizing app browser-emulation coverage.
---

The user estimates device usage for the app as 40% iOS, 30% Android, and 30% Windows.

**Why:** The estimate is intended to reflect device usage, not workflow run frequency or measured telemetry.

**How to apply:** Prioritize simulated mobile coverage with iPhone-like Playwright WebKit and Pixel-like Chromium profiles, while preserving full readiness coverage on pull requests and main pushes.
