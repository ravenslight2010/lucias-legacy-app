# Windows LAN host

This guide covers the Windows installer and the checks required before a
facility relies on the host. Do not install it on the real facility computer,
move production data, buy a domain, or change router/DHCP settings as part of
development verification. The app is for a private facility network; this setup
does not expose it to the public internet.

## Choose an HTTPS certificate mode

The installer offers two options. **Domain mode is the preferred option when
the facility already owns a domain**: clients use a publicly trusted
certificate, so no device needs a manually installed certificate. **Local mode
works without a domain**, but every phone, tablet, and PC must trust the
host's local certificate authority.

Windows Server can host internal DNS with its DNS Server role, but it does not
replace the registrar or public DNS provider for a domain you own. Domain mode
currently uses Cloudflare DNS validation. Create a Cloudflare API token limited
to Zone Read and DNS Edit for the one selected zone; the installer collects it
securely and stores it with SYSTEM/Administrators-only permissions. DNS
validation proves domain control without opening an internet-facing web port.
The installer does not change internal DNS records, the router, or the public
DNS zone for you.

For domain mode, arrange for the facility's DNS to resolve the chosen hostname
to the host's private LAN address. A public DNS-01 certificate does not mean the
app should be internet-accessible. Do not create public port forwards. If the
facility DNS cannot return the private address, ask the network administrator
about an internal DNS record; changing router/DHCP configuration is outside
this installer.

For local mode, Caddy creates a local certificate authority on the host and
the installer adds its root to the host's Windows trusted-root store. The
optional address `https://lucia.local` is advertised with mDNS. The same
certificate also covers the selected private LAN IPv4 address. The tray lets
you select either address and updates the QR code; use the direct IP if a
device does not resolve `.local`.

### Trust the local certificate on client devices

Copy `C:\ProgramData\LuciasLegacy\public\local-root-ca.crt` to each client
through a trusted method. Do not share the private Caddy data directory or
private key.

- **Windows:** open the `.crt` file, choose Install Certificate, select Current
  User, and place it in Trusted Root Certification Authorities. Restart the
  browser and open the tray app's HTTPS address.
- **Android:** in Settings, use the security or credential settings to install
  the file as a CA certificate. Android may warn that the user certificate can
  be used to inspect network traffic. Browser trust behavior depends on the
  Android version; test Chrome on the actual device.
- **iPhone/iPad:** install the certificate profile, then enable full trust for
  it under Settings → General → About → Certificate Trust Settings. Test Safari
  on the actual device.

The local CA is trusted by the host and is only for this app. Do not install it
on devices that should not use the facility app. Remove the certificate from
client devices if the facility switches to domain mode or uninstalls the host.

## Host setup

Use a dedicated, administrator-managed Windows PC on the facility's **Private**
or company **Domain** network profile. Connect it by Ethernet where possible, prevent sleep and
hibernation while plugged in, and arrange a reserved LAN address with the
network administrator before clients depend on it. Router/DHCP changes are
owner-managed and are not made by the installer. Keep Windows and the facility
network physically secured.

Run `Get-Legacy.cmd` as Administrator and choose a certificate mode. Domain
mode also asks for the hostname, certificate notification email, and scoped
Cloudflare token. Local mode asks for the host's private LAN IPv4 address; have
the network administrator reserve it so the certificate and direct address
remain valid. The installer keeps the existing `C:\runcalc\legacy` layout,
registers the SYSTEM startup and update tasks, and keeps application secrets
out of standard-user access. Existing installs keep their database, secrets,
and accounts when the unattended daily updater runs. That updater never asks
for certificate settings; an administrator switches an existing host to HTTPS
by rerunning the installer interactively.

After setup, the host serves the app and API through Caddy on TCP 443. The API
binds to loopback on TCP 8080; PostgreSQL stays local. The firewall removes the
old web/API inbound rules and allows HTTPS from the local subnet on a Private
or company Domain network. Local certificate mode also allows mDNS discovery on UDP 5353 from
that local subnet; it does not carry app or API traffic. If staff devices are on a different private subnet from the host (for example
a staff-only Wi-Fi), an administrator can add it. Updates keep private-range
subnets added this way. The router must also allow TCP 443 between the two:

```powershell
Set-NetFirewallRule -DisplayName "Lucia Legacy HTTPS 443" `
  -RemoteAddress "LocalSubnet","10.0.20.0/24"
```

Do not add a guest network. Do not manually open
8080, 5173, PostgreSQL, or port 80.

The all-users startup folder launches a small native PowerShell tray app when a
user signs in. It displays Healthy / Starting / Stopped, the HTTPS address and
QR code, Open, Restart, and Open Logs. Closing its window only hides it; exiting
the tray app does not stop the server. Standard users can request a controlled
restart through a fixed SYSTEM task and cannot read server secrets.

## Encrypted nightly backup and restore

The installer asks for an encryption passphrase twice. Keep the original
passphrase in an approved password manager **off the host**; it is required to
restore after this Windows computer is lost. The host keeps only a
machine-protected copy for the SYSTEM task. Do not save the original passphrase
with the backups.

The SYSTEM task runs nightly at 2:00 AM, whether or not anyone is logged in.
It uses the installed PostgreSQL client tools and the backup program's actual
command (`backup --output <file>`), encrypts the archive, verifies it, retains
30 days, and writes a redacted status log outside the install folder:

```powershell
Get-ScheduledTask -TaskName LuciaLegacyDailyBackup |
  Select-Object TaskName,State,Principal
Get-ScheduledTaskInfo -TaskName LuciaLegacyDailyBackup |
  Select-Object LastRunTime,LastTaskResult
Get-Content "$env:ProgramData\LuciasLegacy\logs\database-backup.log"
Get-ChildItem "$env:ProgramData\LuciasLegacy\backups"
```

`LastTaskResult` should be `0` after a successful run. Archives live in
`C:\ProgramData\LuciasLegacy\backups`, outside `C:\runcalc\legacy`. They are
encrypted and are not an offsite backup. Copy them to an approved separate
failure domain using a separately reviewed process; offsite storage is not
configured by this installer.

For recovery, provision a fresh isolated PostgreSQL database on a trusted
computer, install matching PostgreSQL client tools, and use the original
passphrase through `BACKUP_ENCRYPTION_PASSPHRASE_FILE`. Verify the archive,
restore only to a newly created empty database with the explicit
`RESTORE_TARGET_DATABASE_URL` and matching `--confirm-target-db`, then run
`verify-restore`. Do not restore over the live `legacy` database. Follow the
complete role, extension, isolation, and review steps in
[`postgresql-backup-restore.md`](postgresql-backup-restore.md). A restore has
not been rehearsed on the facility host until the owner completes this procedure
with a real encrypted host backup.

Uninstall asks whether to delete encrypted backups. If they are kept, the
installer removes its local machine-protected passphrase copy and other host
configuration; the off-host passphrase is still needed to recover the saved
archives. It leaves the existing PostgreSQL service and live database in place,
matching the previous uninstaller behavior. Do not use uninstall/reinstall as
an update; use the unattended updater or the administrator setup flow.

## What automated checks cover

The Windows production smoke check builds and starts the single API production
server, confirms that it serves the built web app, and checks liveness and
readiness. The mock-backed installer lifecycle test still checks rollback and
preservation using a temporary installation path.

The real installer acceptance job runs on a disposable elevated GitHub-hosted
Windows runner. It exercises local HTTPS setup, Secure sign-in cookies,
authenticated session reuse and a synchronized run, the existing-install
unattended update and rollback, the SYSTEM encrypted backup task and isolated
restore, and uninstall cleanup while preserving the synthetic PostgreSQL data.
The startup recovery simulation exercises the SYSTEM task and PostgreSQL
readiness on a disposable runner. These jobs do not use facility data, do not
perform a real computer reboot, and do not test real phones.

## Required real-host and device checks

Do these checks on a disposable Windows VM first. Only after they pass should
the owner separately approve any facility-host installation.

1. Confirm the Windows network profile is Private or DomainAuthenticated, the machine does not sleep,
   the LAN address is reserved, and its host firewall has no public-profile
   Lucia rule. Do not add router port forwarding.
2. Install each chosen certificate mode. For domain mode, confirm the hostname
   resolves to the private host address on the facility network and the
   automatic renewal task succeeds. For local mode, trust the published root
   certificate on every intended client.
3. Restart Windows with no user logged in. From another device, open the HTTPS
   address, sign in, close/reopen the browser, and confirm the session remains.
4. Start a synthetic run on one device. Confirm another signed-in device sees
   the update, edit a value on the second device, and confirm it synchronizes
   back. Confirm live sync streaming stays connected.
5. Test `lucia.local` on the actual Windows, Android, and iOS devices. If it
   fails, select the direct LAN IP in the tray, scan its updated QR code, and
   arrange internal DNS through the network administrator if desired.
6. Confirm TCP 443 works from the facility subnet, while TCP 8080, 5173, 5432,
   and 80 are not reachable from a second device.
7. Trigger a backup while logged out, confirm the task result and encrypted
   archive, restore it into a separate isolated database, and verify the
   recovered app data. Confirm the passphrase is available off the host.
8. Check tray health, Open, Restart, and Open Logs from a standard-user
   account. Close and exit the tray app and confirm the server keeps running.
9. Test uninstall on the disposable VM. Confirm its tasks, tray startup link,
   firewall rule, local certificate, app files, and host configuration are
   removed. Verify that choosing to keep backups leaves only the encrypted
   backup directory.

Real reboot behavior, client certificate trust, cross-device sync, local
network DNS/mDNS, certificate renewal, backup recovery from a real host archive,
and the full uninstall prompt have not been independently observed on facility
hardware and phones. Record the results before relying on the system for
production work.

## Update recovery

The unattended daily updater uses the existing install path and SYSTEM task.
On an existing HTTP install it preserves the prior behavior and does not prompt;
HTTPS is enabled only after an administrator interactively configures it. The
real Windows acceptance job verifies updates preserve configuration and rolls
back the prior app after controlled build, dependency-install, and schema-push
failures. Keep detailed host logs private; do not attach unredacted logs or
configuration contents to CI.

## Database least privilege

The application role is `legacy`. It must not have `CREATEROLE`. The separate
`audit_maintenance` role is `NOLOGIN`, `NOSUPERUSER`, `NOCREATEDB`,
`NOCREATEROLE`, `NOINHERIT`, `NOREPLICATION`, and `NOBYPASSRLS`.

## Updating the server from the app

Supervisors and managers can open **App updates** on any signed-in device. The
**Server** section shows the installed version, whether GitHub `main` is newer,
and an **Update server** button.

- The button starts the same `LuciaLegacyHostUpdate` task as the nightly update.
- Updates wait while a run is running. A paused or ended run does not block them.
- A version installs only when its `Legacy automated readiness result` check
  passed. The nightly 3:00 AM update skips other versions. In the app, a
  supervisor or manager can read the warning and choose **Proceed** for that
  exact version, or **Cancel**.
- A temporary Supervisor PIN unlock does not allow server updates.

The app and the updater communicate through `config\run-state.json`,
`config\update-request.json` and `config\update-status.json` under the install
folder. Details of each attempt are in `logs\host-update.log`.

The first update that adds this feature is installed the old way (nightly, or by
starting the `LuciaLegacyHostUpdate` task).
