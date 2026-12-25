# Windows self-hosting verification

This checklist covers the Windows installer and scheduled-task path. It should
be completed on an isolated Windows host before moving a live facility to the
host.

## What CI verifies

The Windows CI lane builds the production API and web app, then starts both
processes on temporary loopback ports. It checks the web page, API liveness,
and that the readiness endpoint returns a valid health response. Windows CI
does not have the disposable PostgreSQL service needed to claim database-backed
readiness is healthy; Linux disposable-PostgreSQL CI owns that assertion.

The ordinary Windows installer lifecycle test builds local source archives and
uses a temporary installation root. It verifies fresh setup, updates that keep
configuration, source revision recording, and restoration of the previous app
after an injected build failure. Its setup path does not elevate, use
`C:\runcalc`, install tools, download a model, create tasks, open firewall rules,
or retain its temporary files.

The opt-in Windows installer acceptance job runs on a disposable elevated
GitHub-hosted Windows runner. It installs the previous source revision, updates
to the dispatched revision, injects a failing build, verifies rollback and
retained configuration/revision, then runs uninstall and verifies that shared
tools remain. It makes machine-wide changes only on that ephemeral runner. It
does not upload installer logs or configuration contents.

## Isolated elevated-host acceptance

Use a disposable Windows VM with a snapshot, administrator access, and no
facility data. Do not use a production or facility host. Record hashes rather
than copying configuration contents into test notes.

1. Run `Get-Legacy.cmd` as Administrator and complete the first install.
2. Confirm `config\.env`, `auth-token-secret.txt`, `postgres-password.txt`, and
   `source-sha.txt` exist. Check the installed revision without exposing other
   configuration:

   ```powershell
   (Get-Content C:\runcalc\legacy\config\source-sha.txt -Raw).Trim() -match '^[0-9a-f]{40}$'
   Get-FileHash C:\runcalc\legacy\config\.env
   ```

3. Confirm `LuciaLegacyApp` runs as `SYSTEM` at startup and the daily updater
   task `LuciaLegacyHostUpdate` exists:

   ```powershell
   Get-ScheduledTask -TaskName LuciaLegacyApp,LuciaLegacyHostUpdate |
     Select-Object TaskName,State,Principal
   ```

4. Confirm the expected listeners and HTTP probes:

   ```powershell
   Get-NetTCPConnection -LocalPort 5173,8080 -State Listen
   Invoke-WebRequest http://127.0.0.1:5173/ -UseBasicParsing
   Invoke-WebRequest http://127.0.0.1:8080/api/livez -UseBasicParsing
   Invoke-WebRequest http://127.0.0.1:8080/api/readyz -UseBasicParsing
   ```

   The API readiness response must be HTTP 200 before the host is considered
   usable.

5. Restart the machine. Confirm the SYSTEM startup task starts both listeners,
   `/api/livez` returns 200, and `/api/readyz` returns 200 after PostgreSQL and
   the app finish starting.
6. Record hashes for `.env`, `auth-token-secret.txt`, and
   `postgres-password.txt`. Run `Get-Legacy.cmd` again. Confirm the app updates,
   `source-sha.txt` advances, configuration hashes stay unchanged, and the
   web/API probes still pass.
7. On this disposable VM only, make a temporary source copy and change its
   root `package.json` `build` script to `node -e "process.exit(1)"`. Run
   `scripts\legacy\setup.ps1` as Administrator with `-RepoRoot` set to that
   copy and `-InstallRoot C:\runcalc\legacy`. Confirm setup exits unsuccessfully,
   the previous `app` payload is restored, and the installed revision and
   configuration hashes do not change. Remove the temporary source copy.
8. Run `Uninstall-Legacy.cmd` as Administrator and confirm both scheduled tasks,
   the two firewall rules, shortcuts, and `C:\runcalc\legacy` are removed.
   Confirm Node.js, pnpm, and PostgreSQL remain installed.

## Fresh install

The isolated-host acceptance steps above cover this real elevated install. CI's
temporary-root lifecycle test is a separate mock-backed check.

## Restart recovery

Restart recovery is not proved by CI. On the disposable VM, restart Windows,
then confirm the SYSTEM task restores the listeners and readiness as described
above. Do not copy raw host logs into CI artifacts or test reports.

## Update recovery

The successful update, retained configuration, and injected build-failure
rollback are covered automatically with disposable data. Real machine-level
recovery is covered only by the disposable-VM update steps above. Confirm that
the prior app and installed revision remain intact after the controlled
failure. Keep installer logs on the VM; do not attach unredacted logs to CI.

## Uninstall cleanup

The opt-in Windows installer acceptance job verifies cleanup on its disposable
runner. The isolated-host acceptance procedure above remains necessary before
using a live facility host.

## Database least privilege

The application role is `legacy`. It must not have `CREATEROLE`. The separate
`audit_maintenance` role is `NOLOGIN`, `NOSUPERUSER`, `NOCREATEDB`,
`NOCREATEROLE`, `NOINHERIT`, `NOREPLICATION`, and `NOBYPASSRLS`.
