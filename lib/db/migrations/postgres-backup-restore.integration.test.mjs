import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { verifyRecoveryApi } from "./recovery-api.fixture.mjs";
import { verifyPitrStaleDeviceRecovery } from "./recovery-stale-device.fixture.mjs";
import {
  createBackup,
  restoreBackup,
  verifyBackup,
  verifyRestoredDatabase,
} from "../../../scripts/src/postgres-backup.mjs";
import {
  resolvePostgresClientTools,
  resolvePostgresTools,
} from "../../../scripts/src/postgres-tools.mjs";
import { restoreDataInPlace } from "../../../scripts/src/postgres-app-restore.mjs";

const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const TEST_PASSPHRASE = "disposable-backup-restore-test-passphrase-2026";

async function chooseLoopbackPort() {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function cleanEnv(overrides = {}) {
  const env = { ...process.env, NODE_ENV: "test" };
  for (const key of Object.keys(env)) {
    if (key.startsWith("PG")) delete env[key];
  }
  delete env.DATABASE_URL;
  delete env.PRODUCTION_DATABASE_URL;
  delete env.BACKUP_SOURCE_DATABASE_URL;
  delete env.RESTORE_TARGET_DATABASE_URL;
  delete env.BACKUP_ENCRYPTION_PASSPHRASE;
  delete env.BACKUP_ENCRYPTION_PASSPHRASE_FILE;
  delete env.REPLIT_DEPLOYMENT;
  return { ...env, ...overrides };
}

function runChecked(command, args, { cwd = repoRoot, env } = {}) {
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: "utf8",
    timeout: 90_000,
    maxBuffer: 8_000_000,
    windowsHide: true,
  });
  assert.ifError(result.error);
  assert.equal(
    result.status,
    0,
    `${path.basename(command)} exited with ${result.status ?? result.signal}\n${result.stdout}\n${result.stderr}`,
  );
  return result;
}

async function startDisposableCluster(prefix, serverTools) {
  const dir = await mkdtemp(path.join(tmpdir(), prefix));
  const dataDir = path.join(dir, "data");
  const socketDir = path.join(dir, "socket");
  const logFile = path.join(dir, "postgres.log");
  const port = await chooseLoopbackPort();
  const password = crypto.randomBytes(18).toString("hex");
  const pwFile = path.join(dir, "initdb-pw");

  await mkdir(socketDir);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(pwFile, `${password}\n`, { encoding: "utf8", mode: 0o600 });

  const env = cleanEnv();
  runChecked(
    serverTools.initdb,
    [
      "-D", dataDir,
      "--username=postgres",
      `--pwfile=${pwFile}`,
      "--auth-local=scram-sha-256",
      "--auth-host=scram-sha-256",
      "--encoding=UTF8",
      "--no-locale",
      "--no-instructions",
    ],
    { env },
  );
  await rm(pwFile, { force: true });

  runChecked(
    serverTools.pg_ctl,
    [
      "-D", dataDir,
      "-l", logFile,
      "-o", `-F -h 127.0.0.1 -p ${port} -k ${socketDir}`,
      "-w", "start",
    ],
    { env },
  );

  return {
    dir,
    dataDir,
    port,
    password,
    urlFor(databaseName) {
      return `postgresql://postgres:${password}@127.0.0.1:${port}/${databaseName}`;
    },
    createDatabase(databaseName) {
      runChecked(
        serverTools.createdb,
        ["--host=127.0.0.1", `--port=${port}`, "--username=postgres", "--no-password", databaseName],
        { env: cleanEnv({ PGPASSWORD: password }) },
      );
      return this.urlFor(databaseName);
    },
    async stopAndRemove() {
      spawnSync(
        serverTools.pg_ctl,
        ["-D", dataDir, "-m", "immediate", "-w", "stop"],
        { env: cleanEnv(), encoding: "utf8", timeout: 30_000, windowsHide: true },
      );
      await rm(dir, { recursive: true, force: true });
    },
  };
}

test(
  "encrypted PostgreSQL recovery preserves data and protections and boots the real API under a restricted restored role",
  { timeout: 180_000 },
  async () => {
    assert.notEqual(process.env.NODE_ENV, "production", "test must not run in production");
    assert.notEqual(process.env.REPLIT_DEPLOYMENT, "1", "test must not run in a deployment");

    const serverTools = resolvePostgresTools({ env: cleanEnv() });
    const clientTools = resolvePostgresClientTools({ env: cleanEnv() });
    const workDir = await mkdtemp(path.join(tmpdir(), "pg-backup-roundtrip-"));

    let sourceCluster;
    let targetCluster;

    try {
      sourceCluster = await startDisposableCluster("pg-backup-src-", serverTools);
      targetCluster = await startDisposableCluster("pg-backup-dst-", serverTools);

      const sourceDbName = "backup_roundtrip_source";
      const sourceUrl = sourceCluster.createDatabase(sourceDbName);

      // Push the real workspace schema and append-only audit/QC protections directly
      // (avoiding nested bare `pnpm` invocations).
      const dbDir = path.join(repoRoot, "lib", "db");
      const drizzleKitBin = path.join(
        dbDir,
        "node_modules",
        ".bin",
        process.platform === "win32" ? "drizzle-kit.cmd" : "drizzle-kit",
      );
      runChecked(drizzleKitBin, ["push", "--force", "--config", "./drizzle.config.ts"], {
        cwd: dbDir,
        env: cleanEnv({ DATABASE_URL: sourceUrl }),
      });
      runChecked(process.execPath, ["./migrations/apply-audit-log-protection.mjs"], {
        cwd: dbDir,
        env: cleanEnv({ DATABASE_URL: sourceUrl }),
      });

      // Seed representative rows and advance sequences (including an empty-table high-water mark).
      const srcPool = new pg.Pool({ connectionString: sourceUrl, max: 1 });
      try {
        // ACLs travel in the archive; cluster-global role definitions do not.
        await srcPool.query(`
          CREATE ROLE recovery_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS;
          GRANT USAGE ON SCHEMA public TO recovery_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO recovery_app;
          GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO recovery_app;
        `);
        await srcPool.query(`
          INSERT INTO production_runs
            (id, cases_needed, cases_left, skids_completed, pizzas_per_min, total_time_sec, batches_needed, inputs)
          VALUES
            (1036, 120, 40, 2, 30, 3600, 4, '{"product":"roundtrip-fixture"}'::jsonb)
        `);
        await srcPool.query(`
          INSERT INTO audit_logs (id, scope, actor, action, resource, changes)
          VALUES (1006, 'live', 'operator-fixture', 'backup_test_seed', 'production_runs:1036', '{"seeded":true}'::jsonb)
        `);
        await srcPool.query(`
          INSERT INTO qc_workflow_events (id, scope, event_type, operation_id, record_id, actor_id, payload)
          VALUES (501, 'live', 'date-code-check', '11111111-1111-4111-8111-111111111111', 'record-fixture', 'qc-fixture', '{"pass":true}'::jsonb)
        `);
        await srcPool.query(`
          INSERT INTO operational_intent_ledger (sequence, scope, date, intent_id, outcome)
          VALUES (9001, 'live', '2026-12-11', 'intent-roundtrip-1', 'accepted')
        `);
        await srcPool.query("SELECT setval('production_runs_id_seq', 2000, true)");
        await srcPool.query("SELECT setval('photo_aliases_id_seq', 77, true)");
        await srcPool.query("SELECT setval('audit_logs_id_seq', 1006, true)");
        await srcPool.query("SELECT setval('qc_workflow_events_id_seq', 501, true)");
        await srcPool.query("SELECT setval('operational_intent_ledger_sequence_seq', 9001, true)");
      } finally {
        await srcPool.end();
      }

      // 1. Create encrypted backup from the disposable source database.
      const backupFile = path.join(workDir, "disposable.pgdump.enc");
      const created = await createBackup({
        outputPath: backupFile,
        env: cleanEnv({
          BACKUP_SOURCE_DATABASE_URL: sourceUrl,
          BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
        }),
        clientTools,
      });

      assert.equal(created.created, true);
      assert.ok(created.tocEntryCount > 0);

      // Confirm archive is encrypted and metadata holds no credentials.
      const encryptedContent = await readFile(backupFile);
      assert.equal(
        encryptedContent.includes(Buffer.from("roundtrip-fixture")),
        false,
        "encrypted backup file must not contain plaintext row data",
      );
      const metadataText = await readFile(`${backupFile}.meta.json`, "utf8");
      assert.doesNotMatch(metadataText, new RegExp(sourceCluster.password));
      assert.doesNotMatch(metadataText, /127\.0\.0\.1|postgres:\/\/|postgresql:\/\//i);
      if (process.platform !== "win32") {
        const archiveStat = await stat(backupFile);
        assert.equal(archiveStat.mode & 0o077, 0, "backup archive should be owner-only (0600)");
      }

      // 2. Independently verify encrypted backup integrity and TOC.
      const verified = await verifyBackup({
        inputPath: backupFile,
        env: cleanEnv({ BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE }),
        clientTools,
      });
      assert.equal(verified.verified, true);
      assert.equal(verified.metadataChecked, true);
      assert.equal(verified.referencesAuditMaintenance, true);
      await assert.rejects(() => createBackup({
        outputPath: backupFile,
        env: cleanEnv({ BACKUP_SOURCE_DATABASE_URL: sourceUrl, BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE }),
        clientTools,
      }), /already exists/);

      // 3. Safeguard checks: refuse overwriting source DB and refuse restoring into non-empty DB.
      await assert.rejects(
        () => restoreBackup({
          inputPath: backupFile,
          confirmTargetDb: sourceDbName,
          env: cleanEnv({
            DATABASE_URL: sourceUrl,
            RESTORE_TARGET_DATABASE_URL: sourceUrl,
            BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
          }),
          clientTools,
        }),
        /same database as DATABASE_URL/,
      );

      // 4. Restore into a fresh empty database on a completely separate disposable cluster
      // where the cluster-global audit_maintenance role does not yet exist.
      const targetDbName = "backup_roundtrip_target";
      const targetUrl = targetCluster.createDatabase(targetDbName);
      const targetAdmin = new pg.Pool({ connectionString: targetUrl, max: 1 });
      try {
        await targetAdmin.query(`
          CREATE ROLE recovery_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS
        `);
      } finally { await targetAdmin.end(); }
      const sameNamedTargetUrl = targetCluster.createDatabase(sourceDbName);
      await assert.rejects(() => restoreBackup({
        inputPath: backupFile, confirmTargetDb: sourceDbName,
        env: cleanEnv({
          RESTORE_TARGET_DATABASE_URL: sameNamedTargetUrl,
          BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
        }), clientTools,
      }), /source database name/);

      // First verify that missing audit_maintenance role fails explicitly without --provision-maintenance-role.
      await assert.rejects(
        () => restoreBackup({
          inputPath: backupFile,
          confirmTargetDb: targetDbName,
          provisionMaintenanceRole: false,
          env: cleanEnv({
            DATABASE_URL: sourceUrl,
            RESTORE_TARGET_DATABASE_URL: targetUrl,
            BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
          }),
          clientTools,
        }),
        /missing the passwordless NOLOGIN role audit_maintenance/,
      );

      // Now restore with --provision-maintenance-role into the isolated target database.
      const restored = await restoreBackup({
        inputPath: backupFile,
        confirmTargetDb: targetDbName,
        provisionMaintenanceRole: true,
        env: cleanEnv({
          DATABASE_URL: sourceUrl,
          RESTORE_TARGET_DATABASE_URL: targetUrl,
          BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
        }),
        clientTools,
      });
      assert.equal(restored.restored, true);
      assert.equal(restored.targetDatabase, targetDbName);
      assert.equal(restored.provisionedMaintenanceRole, true);

      // Refusing a second restore into the now non-empty target database.
      await assert.rejects(
        () => restoreBackup({
          inputPath: backupFile,
          confirmTargetDb: targetDbName,
          provisionMaintenanceRole: true,
          env: cleanEnv({
            DATABASE_URL: sourceUrl,
            RESTORE_TARGET_DATABASE_URL: targetUrl,
            BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
          }),
          clientTools,
        }),
        /non-empty database/,
      );

      // 5. Run built-in post-restore verification.
      const verifyReport = await verifyRestoredDatabase({
        confirmTargetDb: targetDbName,
        env: cleanEnv({ RESTORE_TARGET_DATABASE_URL: targetUrl }),
        clientTools,
      });
      assert.equal(verifyReport.verified, true);
      assert.ok(verifyReport.tableCount > 0);
      assert.ok(verifyReport.verifiedSequenceCount > 0);
      assert.equal(verifyReport.auditLogsGuard, true);
      assert.equal(verifyReport.qcWorkflowEventsGuard, true);
      assert.equal(verifyReport.auditMaintenanceRoleSafe, true);
      assert.equal(verifyReport.auditMaintenanceSequenceGrant, true);
      assert.equal(verifyReport.auditMaintenanceTableGrant, true);
      assert.equal(verifyReport.auditMaintenanceFunctionGrants, true);

      // 6. Directly verify restored rows, sequence high-water marks, and active append-only enforcement.
      const dstPool = new pg.Pool({ connectionString: targetUrl, max: 1 });
      try {
        const runs = await dstPool.query("SELECT id, inputs FROM production_runs");
        assert.deepEqual(runs.rows, [{ id: 1036, inputs: { product: "roundtrip-fixture" } }]);

        const audits = await dstPool.query("SELECT id, actor, action FROM audit_logs");
        assert.deepEqual(audits.rows, [{ id: 1006, actor: "operator-fixture", action: "backup_test_seed" }]);

        const qcEvents = await dstPool.query("SELECT id, event_type, actor_id FROM qc_workflow_events");
        assert.deepEqual(qcEvents.rows, [{ id: 501, event_type: "date-code-check", actor_id: "qc-fixture" }]);

        const nextSeq = await dstPool.query(`
          SELECT
            nextval('production_runs_id_seq')::int AS run_next,
            nextval('photo_aliases_id_seq')::int AS empty_high_water_next,
            nextval('operational_intent_ledger_sequence_seq')::int AS ledger_next
        `);
        assert.deepEqual(nextSeq.rows[0], {
          run_next: 2001,
          empty_high_water_next: 78,
          ledger_next: 9002,
        });

        await assert.rejects(
          () => dstPool.query("UPDATE audit_logs SET action = 'tampered' WHERE id = 1006"),
          (error) => error.code === "42501" && /audit_logs is append-only/.test(error.message),
        );
        await assert.rejects(
          () => dstPool.query("DELETE FROM audit_logs WHERE id = 1006"),
          (error) => error.code === "42501" && /audit_logs is append-only/.test(error.message),
        );
        await assert.rejects(
          () => dstPool.query("UPDATE qc_workflow_events SET event_type = 'tampered' WHERE id = 501"),
          (error) => error.code === "42501" && /qc_workflow_events is append-only/.test(error.message),
        );
        await assert.rejects(
          () => dstPool.query("DELETE FROM qc_workflow_events WHERE id = 501"),
          (error) => error.code === "42501" && /qc_workflow_events is append-only/.test(error.message),
        );
      } finally {
        await dstPool.end();
      }

      // Boot the real entrypoint, without schema push or startup test bypasses.
      await verifyRecoveryApi({ repoRoot, targetUrl, chooseLoopbackPort });

      // A missing cluster-global owner must roll the restore back, not leave partial tables.
      const ownerPool = new pg.Pool({ connectionString: sourceUrl, max: 1 });
      try {
        await ownerPool.query("CREATE ROLE recovery_fixture_owner NOLOGIN");
        await ownerPool.query("CREATE VIEW recovery_fixture_view AS SELECT id FROM production_runs");
        await ownerPool.query("ALTER VIEW recovery_fixture_view OWNER TO recovery_fixture_owner");
      } finally { await ownerPool.end(); }
      const ownerArchive = path.join(workDir, "missing-owner.enc");
      await createBackup({
        outputPath: ownerArchive,
        env: cleanEnv({ BACKUP_SOURCE_DATABASE_URL: sourceUrl, BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE }),
        clientTools,
      });
      const failureName = "backup_restore_failure";
      const failureUrl = targetCluster.createDatabase(failureName);
      const failureEnv = cleanEnv({
        RESTORE_TARGET_DATABASE_URL: failureUrl,
        BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
        // Poison inherited configured credentials: none can influence a generated target.
        DATABASE_URL: "postgresql://unused:unused@unreachable.invalid/never_contact",
        PGSERVICE: "never_contact", PGHOST: "unreachable.invalid",
      });
      await assert.rejects(() => restoreBackup({
        inputPath: ownerArchive, confirmTargetDb: failureName, env: failureEnv, clientTools,
      }), /archive command exited/);
      const failurePool = new pg.Pool({ connectionString: failureUrl, max: 1 });
      try {
        const partial = await failurePool.query("SELECT count(*)::int n FROM pg_tables WHERE schemaname='public'");
        assert.equal(partial.rows[0].n, 0, "failed restore must roll back all archive objects");
      } finally { await failurePool.end(); }
      const remapped = await restoreBackup({
        inputPath: ownerArchive, confirmTargetDb: failureName, noOwner: true,
        env: failureEnv, clientTools,
      });
      assert.equal(remapped.restored, true);
    } finally {
      if (sourceCluster) await sourceCluster.stopAndRemove();
      if (targetCluster) await targetCluster.stopAndRemove();
      await rm(workDir, { recursive: true, force: true });
    }
  },
);

test(
  "point-in-time recovery blocks stale post-backup device writes from overwriting the restored snapshot",
  { timeout: 180_000 },
  async () => {
    assert.notEqual(process.env.NODE_ENV, "production", "test must not run in production");
    assert.notEqual(process.env.REPLIT_DEPLOYMENT, "1", "test must not run in a deployment");

    const serverTools = resolvePostgresTools({ env: cleanEnv() });
    const clientTools = resolvePostgresClientTools({ env: cleanEnv() });
    const workDir = await mkdtemp(path.join(tmpdir(), "pg-pitr-stale-device-"));

    let sourceCluster;
    let targetCluster;

    try {
      sourceCluster = await startDisposableCluster("pg-pitr-src-", serverTools);
      targetCluster = await startDisposableCluster("pg-pitr-dst-", serverTools);

      const sourceDbName = "pitr_stale_device_source";
      const targetDbName = "pitr_stale_device_target";
      const sourceUrl = sourceCluster.createDatabase(sourceDbName);
      const targetUrl = targetCluster.createDatabase(targetDbName);

      const dbDir = path.join(repoRoot, "lib", "db");
      const drizzleKitBin = path.join(
        dbDir,
        "node_modules",
        ".bin",
        process.platform === "win32" ? "drizzle-kit.cmd" : "drizzle-kit",
      );
      runChecked(drizzleKitBin, ["push", "--force", "--config", "./drizzle.config.ts"], {
        cwd: dbDir,
        env: cleanEnv({ DATABASE_URL: sourceUrl }),
      });
      runChecked(process.execPath, ["./migrations/apply-audit-log-protection.mjs"], {
        cwd: dbDir,
        env: cleanEnv({ DATABASE_URL: sourceUrl }),
      });

      const srcPool = new pg.Pool({ connectionString: sourceUrl, max: 1 });
      try {
        await srcPool.query(`
          CREATE ROLE recovery_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS;
          GRANT USAGE ON SCHEMA public TO recovery_app;
          GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO recovery_app;
          GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO recovery_app;
        `);
      } finally {
        await srcPool.end();
      }

      const targetAdmin = new pg.Pool({ connectionString: targetUrl, max: 1 });
      try {
        await targetAdmin.query(`
          CREATE ROLE recovery_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE
            NOREPLICATION NOBYPASSRLS
        `);
      } finally {
        await targetAdmin.end();
      }

      const backupFile = path.join(workDir, "pitr-t0.pgdump.enc");

      await verifyPitrStaleDeviceRecovery({
        repoRoot,
        sourceUrl,
        targetUrl,
        chooseLoopbackPort,
        async createBackupAtT0() {
          const created = await createBackup({
            outputPath: backupFile,
            env: cleanEnv({
              BACKUP_SOURCE_DATABASE_URL: sourceUrl,
              BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
            }),
            clientTools,
          });
          assert.equal(created.created, true);
          const verified = await verifyBackup({
            inputPath: backupFile,
            env: cleanEnv({ BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE }),
            clientTools,
          });
          assert.equal(verified.verified, true);
        },
        async restoreBackupToTarget() {
          const restored = await restoreBackup({
            inputPath: backupFile,
            confirmTargetDb: targetDbName,
            provisionMaintenanceRole: true,
            env: cleanEnv({
              DATABASE_URL: sourceUrl,
              RESTORE_TARGET_DATABASE_URL: targetUrl,
              BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
            }),
            clientTools,
          });
          assert.equal(restored.restored, true);
          const report = await verifyRestoredDatabase({
            confirmTargetDb: targetDbName,
            env: cleanEnv({ RESTORE_TARGET_DATABASE_URL: targetUrl }),
            clientTools,
          });
          assert.equal(report.verified, true);
        },
      });
    } finally {
      if (sourceCluster) await sourceCluster.stopAndRemove();
      if (targetCluster) await targetCluster.stopAndRemove();
      await rm(workDir, { recursive: true, force: true });
    }
  },
);

test(
  "in-app restore replaces data as the table owner, moves sync counters forward, and is all-or-nothing",
  { timeout: 180_000 },
  async () => {
    const serverTools = resolvePostgresTools({ env: cleanEnv() });
    const clientTools = resolvePostgresClientTools({ env: cleanEnv() });
    const workDir = await mkdtemp(path.join(tmpdir(), "pg-app-restore-"));
    let cluster;
    let pool;
    try {
      cluster = await startDisposableCluster("pg-app-restore-db-", serverTools);
      const adminUrl = cluster.createDatabase("app_restore");
      const dbDir = path.join(repoRoot, "lib", "db");
      const drizzleKitBin = path.join(dbDir, "node_modules", ".bin", process.platform === "win32" ? "drizzle-kit.cmd" : "drizzle-kit");
      runChecked(drizzleKitBin, ["push", "--force", "--config", "./drizzle.config.ts"], { cwd: dbDir, env: cleanEnv({ DATABASE_URL: adminUrl }) });
      runChecked(process.execPath, ["./migrations/apply-audit-log-protection.mjs"], { cwd: dbDir, env: cleanEnv({ DATABASE_URL: adminUrl }) });

      // The app connects as an ordinary table owner, not a superuser.
      const admin = new pg.Pool({ connectionString: adminUrl, max: 1 });
      await admin.query(`
        CREATE ROLE app_owner LOGIN PASSWORD 'app-owner-test' NOSUPERUSER;
        GRANT USAGE ON SCHEMA public TO app_owner;
        DO $$ DECLARE t record; BEGIN
          FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
            EXECUTE format('ALTER TABLE public.%I OWNER TO app_owner', t.tablename);
          END LOOP;
        END $$;
      `);
      await admin.end();
      const appUrl = `postgresql://app_owner:app-owner-test@127.0.0.1:${cluster.port}/app_restore`;
      pool = new pg.Pool({ connectionString: appUrl, max: 1 });
      await pool.query(`
        INSERT INTO users (id, username, password_hash) VALUES ('kept', 'kept-user', 'hash');
        -- A child table that sorts before its parent in the archive.
        INSERT INTO user_roles (user_id, role) VALUES ('kept', 'manager');
        INSERT INTO audit_logs (scope, actor, action, resource, changes) VALUES ('live', 'kept', 'seed', 'x', '{}');
        INSERT INTO data_reset (scope, epoch) VALUES ('live', 3);
        INSERT INTO sync_outbox_cursors (scope, cursor) VALUES ('live', 5);
      `);

      const env = cleanEnv({ DATABASE_URL: appUrl, BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE });
      const archive = path.join(workDir, "app.pgdump.enc");
      await createBackup({ outputPath: archive, env, clientTools });

      await pool.query(`
        INSERT INTO users (id, username, password_hash) VALUES ('later', 'later-user', 'hash');
        INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
          VALUES ('22222222-2222-4222-8222-222222222222', 'later', 'token', now() + interval '1 day');
        UPDATE data_reset SET epoch = 9 WHERE scope = 'live';
        UPDATE sync_outbox_cursors SET cursor = 40 WHERE scope = 'live';
      `);
      const usernames = async () => (await pool.query("SELECT username FROM users ORDER BY 1")).rows.map((row) => row.username);

      await assert.rejects(
        restoreDataInPlace({ inputPath: archive, env: { ...env, BACKUP_ENCRYPTION_PASSPHRASE: "wrong-passphrase-wrong" }, clientTools }),
        /Wrong passphrase/,
      );

      // A failure part-way through leaves current data and protections alone.
      await pool.query("ALTER TABLE users ADD CONSTRAINT refuse_kept CHECK (username <> 'kept-user') NOT VALID");
      await assert.rejects(
        restoreDataInPlace({ inputPath: archive, env, clientTools }),
        (error) => /nothing was changed/.test(error.message) && !error.message.includes("refuse_kept"),
      );
      assert.deepEqual(await usernames(), ["kept-user", "later-user"]);
      await pool.query("ALTER TABLE users DROP CONSTRAINT refuse_kept");

      await restoreDataInPlace({ inputPath: archive, env, clientTools });
      assert.deepEqual(await usernames(), ["kept-user"]);
      const state = (await pool.query(`SELECT
        (SELECT count(*)::int FROM auth_sessions) AS sessions,
        (SELECT epoch FROM data_reset WHERE scope = 'live') AS epoch,
        (SELECT epoch FROM data_reset WHERE scope = 'database-restore') AS generation,
        (SELECT cursor::int FROM sync_outbox_cursors WHERE scope = 'live') AS cursor`)).rows[0];
      assert.deepEqual(state, { sessions: 0, epoch: 10, generation: 1, cursor: 41 });
      await assert.rejects(pool.query("DELETE FROM audit_logs"), "audit protection must be active again");

      await pool.query("ALTER TABLE users ADD COLUMN added_later text");
      await assert.rejects(restoreDataInPlace({ inputPath: archive, env, clientTools }), /different app version/);
    } finally {
      await pool?.end();
      await cluster?.stopAndRemove();
      await rm(workDir, { recursive: true, force: true });
    }
  },
);
