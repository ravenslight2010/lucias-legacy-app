import assert from "node:assert/strict";
import { chmod, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import test from "node:test";
import {
  ARCHIVE_FORMAT,
  authenticateEncryptedFile,
  buildLibpqEnvironment,
  buildSafeMetadata,
  createBackup,
  encryptStreamToFile,
  parseCliArgs,
  parsePostgresConnectionUrl,
  redactSecrets,
  resolveEncryptionPassphrase,
  validateRestoreTarget,
} from "./postgres-backup.mjs";

const VALID_PASSPHRASE = "test-only-passphrase-at-least-16-chars";

test("parseCliArgs rejects passphrases passed on the command line", () => {
  assert.throws(
    () => parseCliArgs(["backup", "--output", "out.enc", "--passphrase", "secret"]),
    /Do not pass encryption passphrases on the command line/,
  );
  assert.throws(
    () => parseCliArgs(["backup", "--output", "out.enc", "--passphrase=secret"]),
    /Do not pass encryption passphrases on the command line/,
  );
});

test("parseCliArgs parses supported flags and rejects unknown arguments", () => {
  assert.deepEqual(
    parseCliArgs([
      "restore",
      "--input",
      "archive.pgdump.enc",
      "--confirm-target-db",
      "isolated_restore",
      "--no-owner",
      "--provision-maintenance-role",
    ]),
    {
      command: "restore",
      flags: {
        inputPath: "archive.pgdump.enc",
        confirmTargetDb: "isolated_restore",
        noOwner: true,
        provisionMaintenanceRole: true,
      },
    },
  );
  assert.throws(() => parseCliArgs(["backup", "--unknown"]), /Unknown argument/);
  assert.throws(() => parseCliArgs(["backup", "--no-owner"]), /Unknown argument/);
  assert.throws(() => parseCliArgs(["backup", "--output", "first", "--output", "second"]), /duplicate flag/);
  assert.throws(() => parseCliArgs(["backup", "--output"]), /requires a value/);
});

test("parsePostgresConnectionUrl and buildLibpqEnvironment isolate credentials from argv and inherited PG vars", () => {
  const parsed = parsePostgresConnectionUrl(
    "postgresql://operator:s3cr3t@db.example.internal:5433/app_restore?sslmode=require&connect_timeout=10",
    "RESTORE_TARGET_DATABASE_URL",
  );
  assert.equal(parsed.host, "db.example.internal");
  assert.equal(parsed.port, 5433);
  assert.equal(parsed.database, "app_restore");
  assert.equal(parsed.user, "operator");
  assert.equal(parsed.password, "s3cr3t");

  const env = buildLibpqEnvironment(parsed, {
    PATH: "/usr/bin",
    DATABASE_URL: "postgresql://prod:prodpass@prod.db/prod",
    BACKUP_SOURCE_DATABASE_URL: "postgresql://src:srcpass@src.db/src",
    RESTORE_TARGET_DATABASE_URL: "postgresql://operator:s3cr3t@db.example.internal:5433/app_restore",
    BACKUP_ENCRYPTION_PASSPHRASE: VALID_PASSPHRASE,
    PGHOST: "stale-host",
    PGPASSWORD: "stale-password",
  });
  assert.equal(env.DATABASE_URL, undefined);
  assert.equal(env.BACKUP_SOURCE_DATABASE_URL, undefined);
  assert.equal(env.RESTORE_TARGET_DATABASE_URL, undefined);
  assert.equal(env.BACKUP_ENCRYPTION_PASSPHRASE, undefined);
  assert.equal(env.PGHOST, "db.example.internal");
  assert.equal(env.PGPORT, "5433");
  assert.equal(env.PGDATABASE, "app_restore");
  assert.equal(env.PGUSER, "operator");
  assert.equal(env.PGPASSWORD, "s3cr3t");
  assert.equal(env.PGSSLMODE, "require");
  assert.equal(env.PGCONNECT_TIMEOUT, "10");

  assert.throws(() => parsePostgresConnectionUrl("mysql://u:p@localhost/db"), /postgres:\/\/ or postgresql:\/\//);
  assert.throws(() => parsePostgresConnectionUrl("postgresql://u:p@localhost/"), /single target database name/);
});

test("resolveEncryptionPassphrase requires a strong passphrase and supports file input", async () => {
  await assert.rejects(
    () => resolveEncryptionPassphrase({}),
    /Encrypted backup storage is required/,
  );
  await assert.rejects(
    () => resolveEncryptionPassphrase({ BACKUP_ENCRYPTION_PASSPHRASE: "too-short" }),
    /at least 16 characters/,
  );
  await assert.rejects(
    () => resolveEncryptionPassphrase({
      BACKUP_ENCRYPTION_PASSPHRASE: VALID_PASSPHRASE,
      BACKUP_ENCRYPTION_PASSPHRASE_FILE: "/tmp/some-file",
    }),
    /not both/,
  );

  const dir = await mkdtemp(path.join(tmpdir(), "pg-backup-pass-"));
  try {
    const passFile = path.join(dir, "passphrase.txt");
    await writeFile(passFile, `${VALID_PASSPHRASE}\n`, { mode: 0o600 });
    const resolved = await resolveEncryptionPassphrase({
      BACKUP_ENCRYPTION_PASSPHRASE_FILE: passFile,
    });
    assert.equal(resolved, VALID_PASSPHRASE);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("validateRestoreTarget blocks production runtimes, missing targets, system DBs, and source/DATABASE_URL overwrites", () => {
  const baseTarget = "postgresql://restore_user:pass@127.0.0.1:5432/isolated_restore";

  assert.throws(
    () => validateRestoreTarget({
      env: { NODE_ENV: "production", RESTORE_TARGET_DATABASE_URL: baseTarget },
      confirmTargetDb: "isolated_restore",
    }),
    /production runtime/,
  );

  assert.throws(
    () => validateRestoreTarget({
      env: { REPLIT_DEPLOYMENT: "1", RESTORE_TARGET_DATABASE_URL: baseTarget },
      confirmTargetDb: "isolated_restore",
    }),
    /production runtime/,
  );

  assert.throws(
    () => validateRestoreTarget({
      env: { DATABASE_URL: "postgresql://app:pass@127.0.0.1:5432/app_db" },
      confirmTargetDb: "app_db",
    }),
    /RESTORE_TARGET_DATABASE_URL must be set explicitly/,
  );

  assert.throws(
    () => validateRestoreTarget({
      env: { RESTORE_TARGET_DATABASE_URL: baseTarget },
      confirmTargetDb: "wrong_db",
    }),
    /--confirm-target-db matching/,
  );

  assert.throws(
    () => validateRestoreTarget({
      env: { RESTORE_TARGET_DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/postgres" },
      confirmTargetDb: "postgres",
    }),
    /system database/,
  );

  assert.throws(
    () => validateRestoreTarget({
      env: {
        DATABASE_URL: "postgresql://app:pass@localhost:5432/isolated_restore",
        RESTORE_TARGET_DATABASE_URL: "postgresql://restore:pass@127.0.0.1:5432/isolated_restore",
      },
      confirmTargetDb: "isolated_restore",
    }),
    /same database as DATABASE_URL/,
  );

  assert.throws(
    () => validateRestoreTarget({
      env: {
        BACKUP_SOURCE_DATABASE_URL: "postgresql://src:pass@[::1]:5432/isolated_restore",
        RESTORE_TARGET_DATABASE_URL: "postgresql://restore:pass@127.0.0.1:5432/isolated_restore",
      },
      confirmTargetDb: "isolated_restore",
    }),
    /same database as BACKUP_SOURCE_DATABASE_URL/,
  );

  const ok = validateRestoreTarget({
    env: {
      DATABASE_URL: "postgresql://app:pass@127.0.0.1:5432/app_db",
      RESTORE_TARGET_DATABASE_URL: baseTarget,
    },
    confirmTargetDb: "isolated_restore",
  });
  assert.equal(ok.parsed.database, "isolated_restore");
});

test("authenticated encryption detects wrong passphrases and tampering", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "pg-backup-crypto-"));
  try {
    const file = path.join(dir, "sample.pgdump.enc");
    const payload = Buffer.from("synthetic-pg-custom-dump-payload-1234567890", "utf8");
    const written = await encryptStreamToFile(Readable.from([payload]), file, VALID_PASSPHRASE);

    const rawCiphertext = await readFile(file);
    assert.equal(rawCiphertext.includes(payload), false, "plaintext payload must not appear on disk");

    const verified = await authenticateEncryptedFile(file, VALID_PASSPHRASE);
    assert.deepEqual(verified, written);

    await assert.rejects(
      () => authenticateEncryptedFile(file, "different-passphrase-at-least-16"),
      /authentication failed/,
    );

    // Tamper with a ciphertext byte.
    const tampered = Buffer.from(rawCiphertext);
    tampered[55] ^= 0xff;
    const tamperedFile = path.join(dir, "tampered.pgdump.enc");
    await writeFile(tamperedFile, tampered);
    await assert.rejects(
      () => authenticateEncryptedFile(tamperedFile, VALID_PASSPHRASE),
      /authentication failed/,
    );

    // Tamper with the authenticated header (salt byte).
    const tamperedHeader = Buffer.from(rawCiphertext);
    tamperedHeader[10] ^= 0x01;
    const tamperedHeaderFile = path.join(dir, "tampered-header.pgdump.enc");
    await writeFile(tamperedHeaderFile, tamperedHeader);
    await assert.rejects(
      () => authenticateEncryptedFile(tamperedHeaderFile, VALID_PASSPHRASE),
      /authentication failed/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("buildSafeMetadata and redactSecrets keep credentials out of metadata and diagnostics", () => {
  const metadata = buildSafeMetadata({
    createdAt: "2026-12-11T00:00:00.000Z",
    encryptedBytes: 256,
    encryptedSha256: "a".repeat(64),
    plaintextSha256: "b".repeat(64),
    tocEntryCount: 42,
    pgDumpVersion: "pg_dump (PostgreSQL) 16.10",
  });
  assert.equal(metadata.format, ARCHIVE_FORMAT);
  const serialized = JSON.stringify(metadata);
  assert.doesNotMatch(serialized, /DATABASE_URL|password|host|user|postgres:\/\//i);

  const secretUrl = "postgresql://produser:UltraSecretPass123@prod.db.internal:5432/prod_db";
  const redacted = redactSecrets(
    `pg_dump failed connecting to ${secretUrl} with PGPASSWORD=UltraSecretPass123`,
    [secretUrl, "UltraSecretPass123", VALID_PASSPHRASE],
  );
  assert.doesNotMatch(redacted, /UltraSecretPass123|prod\.db\.internal|produser/);
  assert.match(redacted, /\[REDACTED\]/);
});

test("createBackup cleans up temporary files and redacts credentials when pg_dump fails", async () => {
  if (process.platform === "win32") return; // POSIX executable fixture; integration lane runs on Linux.
  const dir = await mkdtemp(path.join(tmpdir(), "pg-backup-fail-"));
  try {
    const fakeDump = path.join(dir, process.platform === "win32" ? "pg_dump.cmd" : "pg_dump");
    if (process.platform === "win32") {
      await writeFile(
        fakeDump,
        `@echo off\r\nif "%1"=="--version" (echo pg_dump 16.10 & exit /b 0)\r\necho fatal: connection to postgresql://secretuser:SuperSecretValue99@db.local:5432/prod failed 1>&2\r\nexit /b 1\r\n`,
        "utf8",
      );
    } else {
      await writeFile(
        fakeDump,
        `#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "pg_dump (PostgreSQL) 16.10"
  exit 0
fi
echo "fatal: connection to postgresql://secretuser:SuperSecretValue99@db.local:5432/prod failed" >&2
exit 1
`,
        "utf8",
      );
      await chmod(fakeDump, 0o755);
    }

    const outDir = path.join(dir, "out");
    const outFile = path.join(outDir, "backup.pgdump.enc");
    await assert.rejects(
      () => createBackup({
        outputPath: outFile,
        env: {
          ...process.env,
          BACKUP_SOURCE_DATABASE_URL: "postgresql://secretuser:SuperSecretValue99@db.local:5432/prod",
          BACKUP_ENCRYPTION_PASSPHRASE: VALID_PASSPHRASE,
        },
        clientTools: {
          pg_dump: fakeDump,
          pg_restore: fakeDump,
          psql: fakeDump,
        },
      }),
      (error) => {
        assert.match(error.message, /pg_dump exited with 1/);
        assert.doesNotMatch(error.message, /SuperSecretValue99|secretuser|db\.local/);
        return true;
      },
    );

    const remaining = await readdir(outDir);
    assert.deepEqual(remaining, [], "failed backup must not leave partial or temporary files behind");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("rejects ambiguous URL parameters, connection-string database names, and malformed protected settings", () => {
  for (const url of [
    "postgresql://u:p@localhost/host%3Dproduction",
    "postgresql://u:p@localhost/db?host=production",
    "postgresql://u:p@localhost/db?dbname=production",
    "postgresql://u:p@localhost/db?sslmode=require&sslmode=disable",
    "postgresql://u:p@localhost/db?options=-c%20session_replication_role=replica",
    "postgresql://u:p@localhost/db#ambiguous",
  ]) assert.throws(() => parsePostgresConnectionUrl(url));
  assert.throws(() => validateRestoreTarget({
    env: { DATABASE_URL: "malformed", RESTORE_TARGET_DATABASE_URL: "postgresql://u:p@localhost/isolated" },
    confirmTargetDb: "isolated",
  }), /Cannot validate protected DATABASE_URL/);
  assert.throws(() => validateRestoreTarget({
    env: { PRODUCTION_DATABASE_URL: "postgresql://u:p@prod/live", RESTORE_TARGET_DATABASE_URL: "postgresql://u:p@alias/live" },
    confirmTargetDb: "live",
  }), /same database as PRODUCTION_DATABASE_URL/);
});
