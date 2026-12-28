---
name: GitHub macOS runner capacity
description: Runner selection for macOS browser automation in GitHub Actions.
---

For Playwright WebKit/PWA emulation, prefer the supported `macos-15-intel` label when hosted ARM64 jobs are canceled before acquiring a runner. Keep the native Safari WebDriver smoke on the runner label that successfully provides actual Safari.

**Why:** GitHub canceled the queued ARM64 PWA job after repeated runner acquisition attempts and reported macOS ARM64 capacity constraints; no tests had started.

**How to apply:** Distinguish runner-capacity cancellations from test failures in job annotations. Use Intel macOS for Playwright emulation when ARM64 capacity blocks execution, and preserve a separate native Safari check.
