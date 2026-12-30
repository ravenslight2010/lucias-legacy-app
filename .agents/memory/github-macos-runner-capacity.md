---
name: GitHub macOS runner capacity
description: Runner selection for macOS browser automation in GitHub Actions.
---

When `macos-15` jobs are canceled before acquiring a runner, use the supported `macos-15-intel` label for both Playwright WebKit/PWA emulation and the native Safari WebDriver smoke. Verify native Safari separately with Apple `safaridriver`; a passing WebKit PWA job does not prove the Safari lane works.

**Why:** GitHub canceled the WebKit PWA and native Safari jobs before assigning runners, while the WebKit PWA lane completed on Intel macOS.

**How to apply:** Distinguish runner-capacity cancellations from test failures in job annotations. Route affected browser jobs to Intel macOS, keep native Safari as a separate check, and report the configured runner label with the actual browser identity.
