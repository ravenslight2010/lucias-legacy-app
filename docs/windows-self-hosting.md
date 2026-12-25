# Windows self-hosting verification

This checklist covers the Windows installer and scheduled-task path. It should
be completed on an isolated Windows host before moving a live facility to the
host.

## What CI verifies

The Windows CI lane builds the production API and web app, then starts both
processes on temporary loopback ports. Its basic smoke check verifies the web
page, API liveness, and readiness response shape. A separate Windows startup
simulation below verifies database-backed readiness against its own disposable
PostgreSQL cluster.

The ordinary Windows installer lifecycle test builds local source archives and
uses a temporary installation root. It verifies fresh setup, updates that keep
configuration, source revision recording, and restoration of the previous app
after an injected build failure. Its setup path does not elevate, use
`C:\runcalc`, install tools, download a model, create tasks, open firewall rules,
or retain its temporary files. That lifecycle test does not prove Windows UAC,
firewall setup, PostgreSQL service configuration, or a full machine-wide
installer run.

The opt-in Windows installer acceptance job runs on a disposable elevated
GitHub-hosted Windows runner and must be dispatched from the current `main`
revision. It installs the previous source revision, seeds a unique synthetic
record in the installation database, and starts the registered daily updater
task as `SYSTEM`. A temporary runner-only wrapper pins the simulated update to
the dispatched revision; normal scheduled updates still read `main`. The task
must launch the installed `update-host.ps1`, which must run `Get-Legacy.cmd` in
scheduled-update mode, reuse the existing tools and configuration, and
preserve the record through application readiness. The test also adds the
marker to the application's operational brand data and creates a disposable
staff session so it can verify the saved record through the authenticated API.

The test injects a failing build, failures in both dependency-install attempts,
a schema-push failure, and a backup-restore failure. It verifies rollback and
retained configuration/revision after each failure and confirms restored app
readiness. The dependency failures are injected directly and do not depend on
registry availability. After uninstall, it reads the marker directly through
the retained PostgreSQL service, reinstalls the app with a temporary copy of
its original configuration, signs the staff account in again, and reads the
marker through the authenticated API. The test restores any prior brand data,
deletes its synthetic database row and staff account, and uninstalls the app
again before discarding the runner. It verifies shared tools remain, makes
machine-wide changes only on that ephemeral runner, uses only runner-generated
configuration and database, and does not upload installer logs or
configuration contents.

On main-branch and manually dispatched Windows CI runs, a startup-recovery
simulation uses a disposable GitHub-hosted Windows runner. It builds a
temporary PostgreSQL cluster, registers the same SYSTEM/AtStartup task used by
setup, starts the task, stops it and its app processes, then starts that task
again and requires the web page, API liveness, and database-backed readiness to
return HTTP 200. This exercises the real Windows scheduler and startup script,
but it is not a machine reboot. After the first successful run, the test stops
the app task and its processes, restarts the disposable database, and manually
launches the same SYSTEM task again. This does not verify Windows PostgreSQL
service autostart, machine boot ordering, or full `Get-Legacy.cmd` setup, which
still need the isolated elevated-host procedure below. The SYSTEM-task
simulation is limited to GitHub-hosted runners and does not run on untrusted
pull-request code.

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
temporary-root lifecycle test is a separate mock-backed check, while the
startup-recovery simulation stages the built payload without running the full
installer or downloading machine tools and models.

## Restart recovery

CI automatically simulates a second launch of the SYSTEM startup task and
checks both listeners plus database-backed readiness. It does not prove a real
Windows reboot or PostgreSQL boot ordering. For that stronger claim, restart
Windows on the disposable VM and confirm the SYSTEM task restores the listeners
and readiness as described above. Do not copy raw host logs into CI artifacts or
test reports.

Latest simulated result (2026-12-25, GitHub-hosted Windows runner,
[run](https://github.com/ravenslight2010/lucias-legacy-app/actions/runs/51836603485)):

| Check after relaunching the SYSTEM task | Result |
| --- | --- |
| SYSTEM principal and AtStartup trigger | Pass |
| Listeners on 5173 and 8080 | Pass |
| Web page and `/api/livez` | Pass |
| Database-backed `/api/readyz` | Pass |
| Real Windows reboot | Not run |
| PostgreSQL Windows service autostart | Not run |

## Update recovery

The successful update, retained configuration, and injected build-failure,
dependency-install-failure, and schema-push-failure rollbacks are covered
automatically with disposable data. The dependency test forces both the
frozen-lockfile and fallback install attempts to fail without contacting a
package registry.
The schema failure is triggered only in the temporary update source copy; the
acceptance test confirms that the prior app payload, installed revision, and
configuration remain unchanged, verifies that the restored app starts, and
checks that no application backup files or temporary test files remain.
Real machine-level recovery is covered only by the disposable-VM update steps
above. Keep installer logs on the VM; do not attach unredacted logs to CI.

## Uninstall cleanup

The opt-in Windows installer acceptance job verifies cleanup on its disposable
runner. The isolated-host acceptance procedure above remains necessary before
using a live facility host.

## Database least privilege

The application role is `legacy`. It must not have `CREATEROLE`. The separate
`audit_maintenance` role is `NOLOGIN`, `NOSUPERUSER`, `NOCREATEDB`,
`NOCREATEROLE`, `NOINHERIT`, `NOREPLICATION`, and `NOBYPASSRLS`.
