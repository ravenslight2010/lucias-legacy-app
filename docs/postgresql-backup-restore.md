# PostgreSQL backup and isolated recovery

This is an **operator-only CLI**, not an API or a browser download feature.
It does not schedule jobs, provision a storage provider, migrate the schema,
repair application records, or cut over production. This archive does not
identify its production database host. Choose provider-native scheduling,
encrypted storage, access controls, and point-in-time recovery separately.

## Recovery boundaries

- A whole-database `pg_dump --format=custom` takes a consistent PostgreSQL
  snapshot of schema and committed data. It includes sequence values, functions,
  triggers, database-object owners, grants/default privileges, and extension
  declarations. It does **not** include cluster-global role definitions,
  passwords, role memberships, tablespaces, server settings, replication slots,
  or provider configuration. Never use `pg_dumpall --globals-only` as a
  credentials-bearing metadata file.
- PostgreSQL sequence allocation is not transactional. Quiesce writers for a
  cutover backup; the verifier checks counters are not behind stored IDs.
  High-water counters on empty tables must remain advanced. Do not reset
  sequences to `MAX(id)`, run the retired serial/identity conversion, or run
  `db push` as part of restoring.
- **Browser localStorage, offline changes, unsynchronized devices, and other
  browser-local state are not in a server database backup.** Coordinate client
  synchronization separately before downtime. Do not claim this procedure
  preserves that state or assume reconnecting old clients is safe after recovery.
- Dumps can contain account/session records, personal data, audit history and
  application secrets stored as data. Treat them as sensitive even though the
  connection URL and encryption passphrase never enter command arguments or
  sidecar metadata. A logical dump is not a full disaster-recovery/PITR solution.

## Prerequisites and operator controls

1. Use a trusted, non-shared operator machine and a private encrypted volume.
   Install Node.js 26 and one matching PostgreSQL client installation containing
   `pg_dump`, `pg_restore`, and `psql` (`pg_config --bindir` or PATH).
   Use clients matching the source major version, never an older `pg_dump`.
   Restore to the same major version for rehearsals; validate upgrades separately.
2. Obtain source read access to **all** application schemas, sequences, large
   objects and data, including RLS-protected rows. Do not accept incomplete
   backups. Use a dedicated least-privileged backup role where feasible.
3. Supply connection settings through a secret manager/environment injection.
   `BACKUP_SOURCE_DATABASE_URL` takes precedence over `DATABASE_URL`.
   Use TLS with hostname verification (`sslmode=verify-full` and trusted CA)
   for remote connections; preserve provider-specific certificate requirements.
   Do not paste credentials into command arguments, shell history, files in the
   repository, logs, tickets, screenshots, or command tracing (`set -x`).
4. Inject `BACKUP_ENCRYPTION_PASSPHRASE` from a secret manager, **or** set
   `BACKUP_ENCRYPTION_PASSPHRASE_FILE` to a protected external file. Use a
   cryptographically random secret of at least 32 bytes, not a human password
   (the CLI minimum is 16 characters). Restrict file permissions to 0600 on
   POSIX or an owner-only ACL on Windows. Keep the secret separate from backups;
   escrow recovery access and rehearse it. No passphrase command-line flag exists.
5. Restrict OS access: PostgreSQL receives credentials in its private child
   environment, not argv. Same-user/admin process-environment inspection can
   still expose them. Do not run on a shared workstation or log environments.
   Standard command-line process listings contain no connection strings.
6. Only simple database names matching `[A-Za-z_][A-Za-z0-9_]{0,62}` are accepted.
   The supported URL query keys are `sslmode`, `sslrootcert`, `sslcert`, `sslkey`,
   `channel_binding`, `connect_timeout`, and `application_name`. Unsupported or
   duplicate parameters fail rather than silently changing the destination.
   Service files, URI host/dbname overrides, and `options` are not supported.

The CLI discards PostgreSQL error output because providers may include sensitive
connection information or row values. Exit codes remain visible. Diagnose
permissions, versions, connectivity and extension availability using separate
approved operator tools without enabling sensitive logging.

## Create and verify an encrypted backup

These commands contain **paths only**, not secret values. The example paths
refer to an externally managed, private backup volume; create it with restricted
permissions first. Never store actual backups, key files or metadata in Git,
CI artifacts, this repository, or a publicly served application directory.

```sh
node scripts/src/postgres-backup.mjs backup \
  --output /secure-backups/lucia-2026-12-11T020000Z.pgdump.enc

node scripts/src/postgres-backup.mjs verify \
  --input /secure-backups/lucia-2026-12-11T020000Z.pgdump.enc
```

`pnpm db:backup <command> ...` is an equivalent convenience command.
The backup streams directly from `pg_dump` into authenticated AES-256-GCM
encryption (random salt/nonce, scrypt key derivation); no plaintext dump is
written. Owner-only temporary encrypted files are removed on handled failures.
An abrupt OS kill/power loss can leave encrypted `.tmp-*` files: investigate
before deleting them. Existing destination files are never overwritten.

The `.meta.json` sidecar contains only format/version, timestamp, sizes,
checksums, TOC count, and client version. It contains no URL, hostname, username,
password, role password, or database name. Keep it with the encrypted archive.
`verify` authenticates the entire ciphertext and compares available sidecar
checksums, then decrypts through `pg_restore --list`. Sidecar hashes help detect
transfer mistakes; they are not signatures or a substitute for authenticated
encryption. The encrypted envelope remains verifiable if the sidecar is lost.
An explicitly supplied `--metadata` path must exist.

Verification of authentication and TOC readability is **not** a full recovery
test. It does not exercise every data block or prove application readiness.
Regularly restore and inspect backups as described below. Store only trusted
archives: PostgreSQL dumps can execute arbitrary SQL under restore privileges.

## Prepare roles, extensions and an isolated destination

- Provision a **new, empty, distinctly named database** using `template0` in an
  isolated recovery cluster/project. Keep the API and all other writers off it.
  Restrict network access and application-role login until verification ends.
  Never use `postgres`, `template0`, `template1`, or a live app database.
  Match source encoding, locale/collation and installed extension versions.
- Inject `RESTORE_TARGET_DATABASE_URL` explicitly. Restore never defaults to
  `DATABASE_URL`. Retain source/configured `DATABASE_URL`,
  `BACKUP_SOURCE_DATABASE_URL` and any `PRODUCTION_DATABASE_URL` so the command
  can reject protected names. It also rejects the archive's source database
  name, even through another host alias. Name checks are deliberately
  conservative across clusters; use a distinct name.
- The CLI refuses production runtimes (`NODE_ENV=production` or
  `REPLIT_DEPLOYMENT=1`), requires a matching `--confirm-target-db`, and refuses
  existing user objects in any schema. These are guardrails, **not proof of
  isolation**: operators must verify the host, project, permissions and absence
  of concurrent writers. The CLI never creates/drops a database or runs
  `--clean`, `--create`, or `--disable-triggers`.
- Database-global properties are not restored into this already-created target:
  database ownership, `CONNECT`/`CREATE`/`TEMP` ACLs, role/database settings,
  connection limits, and provider network controls need separate review.
- Pre-provision the source's object-owner and grant-recipient roles on the
  recovery cluster as **NOLOGIN roles without passwords**, matching the reviewed
  privilege model. Never copy passwords or broad production memberships.
  Grant necessary ownership-change permissions to the restore operator.
  A default restore preserves object owners and ACLs and fails if roles are
  absent. `--no-owner` is an explicit alternative for a mapped recovery owner;
  it does **not** omit ACLs, so referenced grantee roles must still exist.
  Review remapped ownership and least privilege before cutover.
- This app requires `audit_maintenance` with `NOLOGIN NOSUPERUSER NOCREATEDB
  NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS`. Provision through an
  authorized cluster administrator, without a password. The optional
  `--provision-maintenance-role` performs only this bounded setup and rejects
  unsafe existing role attributes. The restore account needs CREATEROLE for
  this option. No membership is automatically granted. Do not grant this role
  to ordinary application accounts.
- Install required **extension binaries/packages** on the target server before
  restoring, using provider-supported mechanisms. The archive recreates extension
  declarations; the restore role needs the relevant privileges. Do not precreate
  application objects in this otherwise empty target. Provider-required prebuilt
  extensions may need a separately reviewed provider-specific recovery method.
  Inventory extension versions, owners, tablespaces, foreign servers/user
  mappings, subscriptions, RLS, custom settings and external resources with a
  DBA; portable logical recovery cannot recreate external services.

## Restore, verify and review

Example target database name: `lucia_recovery_20261211`. Supply its URL through
the secret manager; it must not point to a configured app database.

```sh
node scripts/src/postgres-backup.mjs restore \
  --input /secure-backups/lucia-2026-12-11T020000Z.pgdump.enc \
  --confirm-target-db lucia_recovery_20261211 \
  --provision-maintenance-role

node scripts/src/postgres-backup.mjs verify-restore \
  --confirm-target-db lucia_recovery_20261211
```

The CLI authenticates the archive **before** connecting to the target, then
restores with `--single-transaction --exit-on-error`. SQL restore failures roll
back archive objects; discard and recreate the isolated target after a failure
instead of trying application repairs. Optional role provisioning is
cluster-global and remains after a failed database restore. Verification runs
after commit: a verification failure leaves restored data for diagnosis, **not**
permission to cut over. The CLI does not repair failed protections.

The report checks public tables, installed extensions, sequence counters against
stored IDs without consuming `nextval`, enabled audit/QC triggers, safe maintenance
role attributes and required maintenance table/column/sequence/function grants.
Also perform the following operator review:

1. Compare schema, table counts, critical record counts and representative
   business records against the expected backup period. Check runs, audit/QC
   evidence, operational intent cursors, and empty-table sequence high-water
   marks. Quiesce source writes or use a saved same-snapshot comparison, not an
   unrelated later snapshot. The generic report is not an exact data reconciliation.
2. Compare extensions, constraints, indexes, functions, owners, grants/default
   privileges, RLS, encoding/collation and all database-level settings against
   the reviewed source inventory. The CLI does not auto-export credentials or
   a role/global inventory.
3. Under a restricted ordinary application role, verify audit/QC UPDATE and
   DELETE fail, maintenance functions are not executable by PUBLIC, and ordinary
   app accounts cannot `SET ROLE audit_maintenance`, disable triggers or bypass
   protections. Audit redaction/deletion remains a separately approved process.
   Never test by modifying real evidence: use a disposable rehearsal copy.
4. Start a matching application revision against the isolated copy, block
   outbound integrations and real user access, rotate/revoke restored sessions
   and sensitive tokens as appropriate, and smoke-test sign-in, roles, runs,
   inventory and synchronization with synthetic users/devices only.
   Do not expose restored personal data in reports, traces or screenshots.

Restoration is not schema migration, sequence repair or application-level data
repair. Approve and test those separately if a different application version is
required.

## Retention, offsite handling and cutover

Adopt an explicit RPO/RTO with an accountable operator. A starting policy to
review is daily encrypted logical backups retained 14 days, weekly copies
retained 8 weeks, and monthly copies retained 12 months; adjust for business,
privacy/deletion, legal-hold and storage requirements. Rotate/delete expired
copies and temporary rehearsal databases using an approved process; account for
offsite/object-versioned copies and escrowed keys.

Keep at least one access-controlled offsite copy in a separate failure domain
and preferably a separate account, with encryption in transit and at rest,
immutable/versioned storage where appropriate, access audit logs, and independent
key recovery. Verify after upload/download, alert on job failures, verify backup
age/size, and rehearse restoration periodically with recorded elapsed time.
Do not put raw data or credentials in backup notifications.

**No provider schedule or offsite storage is configured by this repository.**
The deployment owner must select the actual database/storage provider and
configure its native scheduler, retention, credential rotation, alerts and PITR
where available. A documented policy alone is not an operational backup.

Before production cutover, obtain approval, announce downtime, stop writers and
background jobs, reconcile/offload device changes, make a final backup, repeat
recovery verification, review permissions/session invalidation and rehearse the
connection change and rollback. Only then switch app connection settings in the
approved deployment process. Preserve the old database read-only for the
approved rollback window and prevent split-brain writes. Reconnecting stale
offline devices requires an explicit synchronization/reconciliation plan.
This CLI never changes deployment settings or performs production cutover.

## Automated regression coverage

```sh
node --test scripts/src/postgres-tools.test.mjs scripts/src/postgres-backup.test.mjs
node --test lib/db/migrations/postgres-backup-restore.integration.test.mjs
```

Portable checks run in the existing readiness suite. Linux CI runs the round
trip in two newly initialized, password-authenticated loopback PostgreSQL
clusters, with the real schema and protections. No configured database URL is
used as an admin/test target; missing local tools fail explicitly. Tests seed
synthetic data only, verify advanced sequence state and active protections, and
check single-transaction rollback on a missing owner. They do not download,
upload, or access production backups.

The same drill boots the real API entrypoint against the freshly restored target
using a password-authenticated, non-superuser application role. That role has no
object ownership, maintenance membership, replication bypass, database creation,
or role administration rights. Its table and sequence grants come from the
archive; the target only pre-provisions the role definition and enables a
synthetic login after restore. No schema push or startup-test bypass runs against
the restored copy.

The drill verifies:

- Full startup, liveness, readiness and health compatibility probes.
- Authentication enforcement, synthetic manager signup/sign-in, restored run,
  audit and QC history reads, and API run creation/readback/deletion using the
  restored sequence high-water mark.
- Ordinary-role audit/QC inserts and trigger-specific UPDATE/DELETE rejections,
  plus denied TRUNCATE, trigger disabling, replication bypass, maintenance-role
  switching and maintenance-function execution.
- Readiness returning 503 when either restored append-only trigger is disabled
  by the disposable administrator, while liveness stays healthy, and readiness
  recovering after re-enabling each trigger.

The API child receives an allowlisted operating-system environment plus generated
test settings only, not configured database URLs, provider credentials or inherited
startup bypass flags. Unrelated background schedulers are disabled. The API
process is stopped before the disposable clusters are removed, including on
failure. Missing PostgreSQL tools or API startup failures fail the drill rather
than falling back to a configured database. This synthetic regression does not
replace the operator review of an actual backup, provider setup or cutover.
