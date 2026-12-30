---
name: Windows installer PowerShell checks
description: Hosted Windows validation is required for PowerShell and HTTP.sys behavior.
---

PowerShell syntax and host-specific behavior in the Windows installer cannot be fully verified from this Replit Linux workspace; the Windows installer acceptance workflow is the authoritative runtime check. A hosted Windows runner can also answer HTTP requests with a generic HTTP.sys-owned 200 response, so status alone does not identify the Lucia app.

**Why:** The workspace has no `pwsh` executable, and PowerShell's Windows networking and scheduled-task APIs are unavailable on Linux. The hosted runner's generic port-80 response must not be mistaken for Lucia being served over plaintext.

**How to apply:** Run the local workflow contract tests first, then require the hosted Windows installer lane to pass. For plaintext HTTP checks, identify the app using stable root-page or health-response fingerprints instead of failing on every 200 response.
