---
name: Windows installer test host
description: Windows CI can have PostgreSQL binaries installed while its service is disabled, and PowerShell can treat zero-row psql output as null.
---

Do not treat PostgreSQL binaries on a Windows host as proof that its service is usable. Check the matching service's start mode, enable it as manual if disabled, then wait for `pg_isready`. For existence queries through `psql`, use `SELECT EXISTS` and cast the captured output before calling string methods; a query returning no rows can yield `$null` in PowerShell. For optional `[string]` parameters in Windows PowerShell, test with `[string]::IsNullOrWhiteSpace()` rather than only `$null -eq $value`; a null default may be coerced to an empty string.

**Why:** The hosted Windows runner had PostgreSQL 17 installed but disabled its service. After enabling it, installer setup reached database provisioning and exposed a separate null-result failure. A later acceptance run skipped loading its saved database password because a typed optional string parameter held an empty string instead of `$null`.

**How to apply:** Use these checks when validating the Windows installer on hosted runners or machines with an existing PostgreSQL installation. Keep diagnostic server-log tails restricted to CI so local database logs do not enter installer logs.
Treat optional typed PowerShell strings as null-or-empty inputs before using them as credentials or environment values.

Scheduled updates run as `SYSTEM` and must not assume user-context tools such as `winget` are available. Reuse the installed Node.js, pnpm, PostgreSQL service, and application configuration, and invoke `.cmd` launchers through `cmd.exe`.

**Why:** The simulated daily updater reached setup under `SYSTEM`, where the interactive install path's dependency/model setup could not run reliably.

**How to apply:** Keep scheduled update mode limited to rebuilding and registering the app with verified installed prerequisites; reserve dependency installation and first-run configuration for interactive setup.
