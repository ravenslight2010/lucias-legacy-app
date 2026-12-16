# Windows self-hosting verification

This checklist covers the Windows installer and scheduled-task path. It should
be completed on an isolated Windows host before moving a live facility to the
host.

## Fresh install

1. Run `Get-Legacy.cmd` as an Administrator.
2. Confirm the installer finishes without falling back to the direct-start
   recovery path.
3. Confirm these files exist under `C:\runcalc\legacy\config`:
   `.env`, `auth-token-secret.txt`, `postgres-password.txt`, and
   `source-sha.txt`.
4. Confirm `source-sha.txt` contains a 40-character commit SHA.
5. Confirm the scheduled task `LuciaLegacyApp` exists and runs as `SYSTEM`.
6. Confirm the two expected listeners exist:

   ```powershell
   Get-NetTCPConnection -LocalPort 5173,8080 -State Listen
   ```

7. Confirm both probes succeed:

   ```powershell
   Invoke-WebRequest http://127.0.0.1:5173/ -UseBasicParsing
   Invoke-WebRequest http://127.0.0.1:8080/api/livez -UseBasicParsing
   Invoke-WebRequest http://127.0.0.1:8080/api/readyz -UseBasicParsing
   ```

The readiness response must be HTTP 200 before the app is considered usable.

## Restart recovery

1. Run `Restart-ScheduledTask -TaskName LuciaLegacyApp`.
2. Wait for `/api/readyz` to return 200 again.
3. Confirm `logs\api.err.log` contains no startup failure and the web page
   remains reachable.

## Update recovery

1. Record the current `config\source-sha.txt`.
2. Run `Get-Legacy.cmd` and confirm the recorded SHA changes only after the
   downloaded payload has been validated.
3. Confirm the build, schema push, API readiness, and web listener all succeed.
4. If build or schema setup fails, confirm the previous `app` directory is
   restored and the failure is recorded in `logs\setup.log` and
   `logs\schema-push.log`.

## Database least privilege

The application role is `legacy`. It must not have `CREATEROLE`. The separate
`audit_maintenance` role is `NOLOGIN`, `NOSUPERUSER`, `NOCREATEDB`,
`NOCREATEROLE`, `NOINHERIT`, `NOREPLICATION`, and `NOBYPASSRLS`.
