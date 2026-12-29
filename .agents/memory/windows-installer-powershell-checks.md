---
name: Windows installer PowerShell checks
description: Replit's Linux workspace cannot execute Windows PowerShell installer scripts.
---

PowerShell syntax and host-specific behavior in the Windows installer cannot be fully verified from this Replit Linux workspace; the Windows installer acceptance workflow is the authoritative runtime check.

**Why:** The workspace has no `pwsh` executable, and PowerShell's Windows networking and scheduled-task APIs are unavailable on Linux.

**How to apply:** Run the local workflow contract tests first, then require the hosted Windows installer lane to pass before treating installer-script changes as verified.
