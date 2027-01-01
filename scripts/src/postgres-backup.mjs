import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { createReadStream } from "node:fs";
import { access, link, mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolvePostgresClientTools } from "./postgres-tools.mjs";

export const ARCHIVE_FORMAT = "LPGBK001";
const ARCHIVE_MAGIC = Buffer.from(ARCHIVE_FORMAT, "ascii");
const SALT_BYTES = 32;
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const HEADER_BYTES = ARCHIVE_MAGIC.length + SALT_BYTES + IV_BYTES;
export const MIN_PASSPHRASE_LENGTH = 16;
const SCRYPT_PARAMS = Object.freeze({ N: 16384, r: 8, p: 1 });
const SYSTEM_DATABASES = new Set(["postgres", "template0", "template1"]);

const LIBPQ_QUERY_ENV_MAP = new Map([
  ["sslmode", "PGSSLMODE"],
  ["sslrootcert", "PGSSLROOTCERT"],
  ["sslcert", "PGSSLCERT"],
  ["sslkey", "PGSSLKEY"],
  ["channel_binding", "PGCHANNELBINDING"],
  ["connect_timeout", "PGCONNECT_TIMEOUT"],
  ["application_name", "PGAPPNAME"],
]);

const MAINTENANCE_ROLE_SQL = `
DO $$
DECLARE
  maintenance_role pg_roles%ROWTYPE;
BEGIN
  SELECT * INTO maintenance_role
  FROM pg_roles
  WHERE rolname = 'audit_maintenance';

  IF NOT FOUND THEN
    CREATE ROLE audit_maintenance
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION;
  ELSIF maintenance_role.rolcanlogin
     OR maintenance_role.rolsuper
     OR maintenance_role.rolcreatedb
     OR maintenance_role.rolcreaterole
     OR maintenance_role.rolreplication
     OR maintenance_role.rolinherit
     OR maintenance_role.rolbypassrls THEN
    RAISE EXCEPTION
      'audit_maintenance exists with unsafe role attributes; refusing to continue';
  END IF;
END
$$;
`.trim();

export function redactSecrets(text, extraSecrets = []) {
  let sanitized = String(text ?? "");
  for (const secret of extraSecrets) {
    if (typeof secret === "string" && secret.length > 0) {
      sanitized = sanitized.split(secret).join("[REDACTED]");
    }
  }
  return sanitized
    .replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/gi, "postgresql://[REDACTED]")
    .replace(/\b(PGPASSWORD|password|passphrase)\s*=\s*[^\s;,"']+/gi, "$1=[REDACTED]");
}

function normalizeHost(hostname) {
  const bare = hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  if (bare === "localhost" || bare === "::1") return "127.0.0.1";
  return bare;
}

export function parsePostgresConnectionUrl(rawUrl, label = "database URL") {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error(`${label} must be set.`);
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`${label} is not a valid PostgreSQL connection URL.`);
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    throw new Error(`${label} must use the postgres:// or postgresql:// scheme.`);
  }
  const host = parsed.hostname.replace(/^\[|\]$/gu, "");
  if (!host || parsed.hash) {
    throw new Error(`${label} must include a hostname.`);
  }
  const port = parsed.port ? Number(parsed.port) : 5432;
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`${label} must include a valid TCP port.`);
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//u, ""));
  if (!/^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/u.test(database)) {
    throw new Error(`${label} must specify a single target database name.`);
  }
  const user = parsed.username ? decodeURIComponent(parsed.username) : "";
  const password = parsed.password ? decodeURIComponent(parsed.password) : "";
  if ([host, user, password].some((value) => /[\r\n\0]/u.test(value))) {
    throw new Error(`${label} contains invalid connection characters.`);
  }
  const queryParams = new Map();
  for (const [key, value] of parsed.searchParams.entries()) {
    const normalizedKey = key.toLowerCase();
    if (!LIBPQ_QUERY_ENV_MAP.has(normalizedKey) || queryParams.has(normalizedKey)) {
      throw new Error(`${label} has unsupported or duplicate connection parameters.`);
    }
    if (LIBPQ_QUERY_ENV_MAP.has(normalizedKey) && value) {
      queryParams.set(normalizedKey, value);
    }
  }
  return {
    host,
    normalizedHost: normalizeHost(host),
    port,
    database,
    user,
    password,
    queryParams,
  };
}

export function sameDatabaseTarget(left, right) {
  return (
    left.normalizedHost === right.normalizedHost
    && left.port === right.port
    && left.database === right.database
  );
}

export function buildLibpqEnvironment(parsedUrl, baseEnv = process.env) {
  const env = {};
  for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "TEMP", "TMP", "TMPDIR", "HOME", "LANG", "LC_ALL"]) {
    if (baseEnv[key] !== undefined) env[key] = baseEnv[key];
  }
  delete env.DATABASE_URL;
  delete env.BACKUP_SOURCE_DATABASE_URL;
  delete env.RESTORE_TARGET_DATABASE_URL;
  delete env.BACKUP_ENCRYPTION_PASSPHRASE;
  delete env.BACKUP_ENCRYPTION_PASSPHRASE_FILE;

  env.PGHOST = parsedUrl.host;
  env.PGPORT = String(parsedUrl.port);
  env.PGDATABASE = parsedUrl.database;
  env.PGCONNECT_TIMEOUT = "15";
  if (parsedUrl.user) env.PGUSER = parsedUrl.user;
  if (parsedUrl.password) env.PGPASSWORD = parsedUrl.password;
  for (const [queryKey, value] of parsedUrl.queryParams.entries()) {
    const envKey = LIBPQ_QUERY_ENV_MAP.get(queryKey);
    if (envKey) env[envKey] = value;
  }
  return env;
}

export async function resolveEncryptionPassphrase(env = process.env) {
  const inline = typeof env.BACKUP_ENCRYPTION_PASSPHRASE === "string"
    ? env.BACKUP_ENCRYPTION_PASSPHRASE
    : "";
  const filePath = typeof env.BACKUP_ENCRYPTION_PASSPHRASE_FILE === "string"
    ? env.BACKUP_ENCRYPTION_PASSPHRASE_FILE.trim()
    : "";
  if (inline && filePath) {
    throw new Error(
      "Set either BACKUP_ENCRYPTION_PASSPHRASE or BACKUP_ENCRYPTION_PASSPHRASE_FILE, not both.",
    );
  }
  let passphrase = inline;
  if (filePath) {
    try {
      passphrase = (await readFile(filePath, "utf8")).replace(/\r?\n$/u, "");
    } catch {
      throw new Error("Could not read BACKUP_ENCRYPTION_PASSPHRASE_FILE.");
    }
  }
  if (!passphrase) {
    throw new Error(
      "Encrypted backup storage is required; set BACKUP_ENCRYPTION_PASSPHRASE or BACKUP_ENCRYPTION_PASSPHRASE_FILE.",
    );
  }
  if (passphrase.length < MIN_PASSPHRASE_LENGTH) {
    throw new Error(
      `Backup encryption passphrase must be at least ${MIN_PASSPHRASE_LENGTH} characters long.`,
    );
  }
  return passphrase;
}

export function resolveBackupSourceUrl(env = process.env) {
  if (env.BACKUP_SOURCE_DATABASE_URL) {
    return {
      rawUrl: env.BACKUP_SOURCE_DATABASE_URL,
      parsed: parsePostgresConnectionUrl(
        env.BACKUP_SOURCE_DATABASE_URL,
        "BACKUP_SOURCE_DATABASE_URL",
      ),
    };
  }
  if (env.DATABASE_URL) {
    return {
      rawUrl: env.DATABASE_URL,
      parsed: parsePostgresConnectionUrl(env.DATABASE_URL, "DATABASE_URL"),
    };
  }
  throw new Error("Set BACKUP_SOURCE_DATABASE_URL or DATABASE_URL before creating a backup.");
}

export function validateRestoreTarget({ env = process.env, confirmTargetDb } = {}) {
  if (env.NODE_ENV === "production" || env.REPLIT_DEPLOYMENT === "1") {
    throw new Error(
      "Refusing to run database restore inside a production runtime (NODE_ENV=production or REPLIT_DEPLOYMENT=1).",
    );
  }
  if (!env.RESTORE_TARGET_DATABASE_URL) {
    throw new Error(
      "RESTORE_TARGET_DATABASE_URL must be set explicitly; restore will never default to DATABASE_URL.",
    );
  }
  const target = parsePostgresConnectionUrl(
    env.RESTORE_TARGET_DATABASE_URL,
    "RESTORE_TARGET_DATABASE_URL",
  );
  if (SYSTEM_DATABASES.has(target.database)) {
    throw new Error(
      `Refusing to restore into system database "${target.database}". Create an isolated target database first.`,
    );
  }
  if (!confirmTargetDb || confirmTargetDb !== target.database) {
    throw new Error(
      `Restore requires --confirm-target-db matching the target database name ("${target.database}").`,
    );
  }
  for (const [envName, rawUrl] of [
    ["DATABASE_URL", env.DATABASE_URL],
    ["BACKUP_SOURCE_DATABASE_URL", env.BACKUP_SOURCE_DATABASE_URL],
    ["PRODUCTION_DATABASE_URL", env.PRODUCTION_DATABASE_URL],
  ]) {
    if (!rawUrl) continue;
    let protectedTarget;
    try {
      protectedTarget = parsePostgresConnectionUrl(rawUrl, envName);
    } catch {
      throw new Error(`Cannot validate protected ${envName}; correct it before restoring.`);
    }
    if (target.database === protectedTarget.database) {
      throw new Error(
        `Refusing to restore into the same database as ${envName}; choose an isolated target database.`,
      );
    }
  }
  return { rawUrl: env.RESTORE_TARGET_DATABASE_URL, parsed: target };
}

export function deriveKey(passphrase, salt) {
  return crypto.scryptSync(passphrase, salt, 32, SCRYPT_PARAMS);
}

async function fileExists(filePath) {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function readEnvelopeParts(inputPath) {
  const info = await stat(inputPath);
  if (!info.isFile() || info.size < HEADER_BYTES + AUTH_TAG_BYTES) {
    throw new Error("Encrypted backup file is missing, truncated, or invalid.");
  }
  const handle = await open(inputPath, "r");
  try {
    const header = Buffer.alloc(HEADER_BYTES);
    const headerRead = await handle.read(header, 0, HEADER_BYTES, 0);
    if (headerRead.bytesRead !== HEADER_BYTES) {
      throw new Error("Encrypted backup header could not be read.");
    }
    if (!header.subarray(0, ARCHIVE_MAGIC.length).equals(ARCHIVE_MAGIC)) {
      throw new Error("Encrypted backup header magic does not match LPGBK001.");
    }
    const authTag = Buffer.alloc(AUTH_TAG_BYTES);
    const tagRead = await handle.read(
      authTag,
      0,
      AUTH_TAG_BYTES,
      info.size - AUTH_TAG_BYTES,
    );
    if (tagRead.bytesRead !== AUTH_TAG_BYTES) {
      throw new Error("Encrypted backup authentication tag could not be read.");
    }
    const salt = header.subarray(ARCHIVE_MAGIC.length, ARCHIVE_MAGIC.length + SALT_BYTES);
    const iv = header.subarray(ARCHIVE_MAGIC.length + SALT_BYTES, HEADER_BYTES);
    return {
      size: info.size,
      header,
      salt,
      iv,
      authTag,
      ciphertextStart: HEADER_BYTES,
      ciphertextEnd: info.size - AUTH_TAG_BYTES - 1,
    };
  } finally {
    await handle.close();
  }
}

export async function encryptStreamToFile(sourceStream, outputPath, passphrase) {
  const salt = crypto.randomBytes(SALT_BYTES);
  const iv = crypto.randomBytes(IV_BYTES);
  const header = Buffer.concat([ARCHIVE_MAGIC, salt, iv]);
  const key = deriveKey(passphrase, salt);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);

  const plaintextHash = crypto.createHash("sha256");
  const encryptedHash = crypto.createHash("sha256");
  const out = await open(outputPath, "wx", 0o600);
  let encryptedBytes = 0;

  const writeChunk = async (chunk) => {
    encryptedHash.update(chunk);
    encryptedBytes += chunk.length;
    let offset = 0;
    while (offset < chunk.length) {
      const { bytesWritten } = await out.write(chunk, offset);
      if (!bytesWritten) throw new Error("Unable to write encrypted archive.");
      offset += bytesWritten;
    }
  };

  try {
    await writeChunk(header);
    for await (const chunk of sourceStream) {
      plaintextHash.update(chunk);
      const encrypted = cipher.update(chunk);
      if (encrypted.length > 0) await writeChunk(encrypted);
    }
    const finalEncrypted = cipher.final();
    if (finalEncrypted.length > 0) await writeChunk(finalEncrypted);

    const authTag = cipher.getAuthTag();
    await writeChunk(authTag);
    await out.sync();

    return {
      plaintextSha256: plaintextHash.digest("hex"),
      encryptedSha256: encryptedHash.digest("hex"),
      encryptedBytes,
    };
  } finally {
    key.fill(0);
    await out.close();
  }
}

export async function authenticateEncryptedFile(inputPath, passphrase) {
  const envelope = await readEnvelopeParts(inputPath);
  const key = deriveKey(passphrase, envelope.salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, envelope.iv);
  decipher.setAAD(envelope.header);
  decipher.setAuthTag(envelope.authTag);

  const encryptedHash = crypto.createHash("sha256");
  const plaintextHash = crypto.createHash("sha256");
  encryptedHash.update(envelope.header);

  if (envelope.ciphertextEnd >= envelope.ciphertextStart) {
    const reader = createReadStream(inputPath, {
      start: envelope.ciphertextStart,
      end: envelope.ciphertextEnd,
    });
    for await (const chunk of reader) {
      encryptedHash.update(chunk);
      const decrypted = decipher.update(chunk);
      if (decrypted.length > 0) plaintextHash.update(decrypted);
    }
  }
  encryptedHash.update(envelope.authTag);

  try {
    const finalChunk = decipher.final();
    if (finalChunk.length > 0) plaintextHash.update(finalChunk);
  } catch {
    throw new Error(
      "Encrypted backup authentication failed: wrong passphrase or corrupted archive.",
    );
  }

  return {
    encryptedBytes: envelope.size,
    encryptedSha256: encryptedHash.digest("hex"),
    plaintextSha256: plaintextHash.digest("hex"),
  };
}

async function runDecryptedArchiveIntoCommand({
  inputPath,
  passphrase,
  command,
  args,
  env,
  secretsToRedact = [],
}) {
  const envelope = await readEnvelopeParts(inputPath);
  const key = deriveKey(passphrase, envelope.salt);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, envelope.iv);
  decipher.setAAD(envelope.header);
  decipher.setAuthTag(envelope.authTag);

  const child = spawn(command, args, {
    env,
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true,
  });

  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => {
    stdout += chunk.toString("utf8");
  });
  child.stderr.resume(); // Never retain provider diagnostics or row contents.

  let stdinError;
  child.stdin.on("error", (error) => { stdinError = error; });

  const childExit = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("PostgreSQL client failed to start.")));
    child.once("close", (code, signal) => resolve({ code, signal }));
  });
  // Attach a handler before streaming, even if spawn fails immediately.
  childExit.catch(() => {});

  let streamError = null;
  try {
    if (envelope.ciphertextEnd >= envelope.ciphertextStart) {
      const reader = createReadStream(inputPath, {
        start: envelope.ciphertextStart,
        end: envelope.ciphertextEnd,
      });
      for await (const chunk of reader) {
        const plain = decipher.update(chunk);
        if (plain.length > 0 && !child.stdin.destroyed && !child.stdin.writableEnded) {
          if (!child.stdin.write(plain)) {
            await new Promise((resolve) => {
              const done = () => {
                child.stdin.off("drain", done);
                child.stdin.off("close", done);
                child.stdin.off("error", done);
                resolve();
              };
              child.stdin.once("drain", done);
              child.stdin.once("close", done);
              child.stdin.once("error", done);
            });
          }
        }
      }
    }
    const finalPlain = decipher.final();
    if (finalPlain.length > 0 && !child.stdin.destroyed) {
      child.stdin.write(finalPlain);
    }
    if (!child.stdin.destroyed) {
      child.stdin.end();
    }
  } catch (error) {
    streamError = error;
    child.stdin.destroy();
  }

  const { code, signal } = await childExit;
  if (code !== 0) {
    throw new Error(
      `PostgreSQL archive command exited with ${code ?? signal}; diagnostics suppressed to protect database contents and credentials.`,
    );
  }
  if (streamError) {
    throw new Error("Encrypted backup decryption failed during archive streaming.");
  }
  if (stdinError && stdinError.code !== "EPIPE") {
    throw new Error("Archive stream failed.");
  }
  return {
    stdout: redactSecrets(stdout, secretsToRedact),
    stderr: redactSecrets(stderr, secretsToRedact),
  };
}

function runCommand(command, args, { env, secretsToRedact = [] } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
    });
    child.stderr.resume();
    child.once("error", (error) => {
      reject(new Error("PostgreSQL client failed to start."));
    });
    child.once("close", (code, signal) => {
      if (code !== 0) {
        reject(new Error(`PostgreSQL client exited with ${code ?? signal}; diagnostics suppressed to protect credentials.`));
        return;
      }
      resolve({
        stdout: redactSecrets(stdout, secretsToRedact),
        stderr: redactSecrets(stderr, secretsToRedact),
      });
    });
  });
}

function parseTocSummary(tocOutput) {
  const entries = tocOutput
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith(";"));
  return {
    tocEntryCount: entries.length,
    referencesAuditMaintenance: /\b(?:audit_maintenance|redact_audit_log)\b/u.test(tocOutput),
    sourceDatabaseHash: crypto.createHash("sha256").update(
      tocOutput.match(/^;\s*dbname:\s*(.+)\s*$/mu)?.[1]?.trim() ?? "",
    ).digest("hex"),
  };
}

export function buildSafeMetadata({
  createdAt = new Date().toISOString(),
  encryptedBytes,
  encryptedSha256,
  plaintextSha256,
  tocEntryCount,
  pgDumpVersion,
}) {
  return {
    format: ARCHIVE_FORMAT,
    createdAt,
    dumpFormat: "postgresql-custom",
    encryption: {
      algorithm: "aes-256-gcm",
      kdf: "scrypt",
      kdfParams: { ...SCRYPT_PARAMS },
    },
    encryptedBytes,
    encryptedSha256,
    plaintextSha256,
    tocEntryCount,
    pgDumpVersion: String(pgDumpVersion ?? "").trim(),
  };
}

export async function verifyBackup({
  inputPath,
  metadataPath,
  env = process.env,
  clientTools,
} = {}) {
  if (!inputPath) {
    throw new Error("verify requires --input <path>.");
  }
  const passphrase = await resolveEncryptionPassphrase(env);
  const secrets = [passphrase];
  const tools = clientTools ?? resolvePostgresClientTools({ env });

  const auth = await authenticateEncryptedFile(inputPath, passphrase);
  const resolvedMetaPath = metadataPath ?? `${inputPath}.meta.json`;
  if (metadataPath && !(await fileExists(resolvedMetaPath))) {
    throw new Error("Explicit backup metadata file does not exist.");
  }
  let metadataChecked = false;
  if (await fileExists(resolvedMetaPath)) {
    const rawMeta = await readFile(resolvedMetaPath, "utf8");
    let meta;
    try {
      meta = JSON.parse(rawMeta);
    } catch {
      throw new Error("Backup metadata file is not valid JSON.");
    }
    if (meta.format !== ARCHIVE_FORMAT) {
      throw new Error("Unsupported backup metadata format.");
    }
    if (meta.encryptedBytes !== auth.encryptedBytes) {
      throw new Error("Backup encrypted byte count does not match metadata.");
    }
    if (meta.encryptedSha256 !== auth.encryptedSha256) {
      throw new Error("Backup encrypted SHA-256 checksum does not match metadata.");
    }
    if (meta.plaintextSha256 !== auth.plaintextSha256) {
      throw new Error("Backup plaintext SHA-256 checksum does not match metadata.");
    }
    metadataChecked = true;
  }

  const listResult = await runDecryptedArchiveIntoCommand({
    inputPath,
    passphrase,
    command: tools.pg_restore,
    args: ["--list"],
    env: buildLibpqEnvironment({ host: "127.0.0.1", port: 1, database: "unused", queryParams: new Map() }, env),
    secretsToRedact: secrets,
  });
  const toc = parseTocSummary(listResult.stdout);
  if (toc.sourceDatabaseHash === crypto.createHash("sha256").update("").digest("hex")) {
    throw new Error("Archive source database identity is missing.");
  }
  if (toc.tocEntryCount === 0) {
    throw new Error("Verified backup archive contains no PostgreSQL TOC entries.");
  }

  return {
    verified: true,
    format: ARCHIVE_FORMAT,
    encryptedBytes: auth.encryptedBytes,
    encryptedSha256: auth.encryptedSha256,
    plaintextSha256: auth.plaintextSha256,
    tocEntryCount: toc.tocEntryCount,
    referencesAuditMaintenance: toc.referencesAuditMaintenance,
    sourceDatabaseHash: toc.sourceDatabaseHash,
    metadataChecked,
  };
}

export async function createBackup({
  outputPath,
  env = process.env,
  clientTools,
} = {}) {
  if (!outputPath) {
    throw new Error("backup requires --output <path>.");
  }
  const resolvedOutput = path.resolve(outputPath);
  const resolvedMeta = `${resolvedOutput}.meta.json`;
  const passphrase = await resolveEncryptionPassphrase(env);
  const { rawUrl, parsed: source } = resolveBackupSourceUrl(env);
  const secrets = [passphrase, rawUrl, source.password].filter(Boolean);

  if ((await fileExists(resolvedOutput)) || (await fileExists(resolvedMeta))) {
    throw new Error(
      "Backup destination already exists; choose a new path. Existing backups are never overwritten.",
    );
  }

  const tools = clientTools ?? resolvePostgresClientTools({ env });
  const pgEnv = buildLibpqEnvironment(source, env);
  await mkdir(path.dirname(resolvedOutput), { recursive: true });

  const suffix = `.tmp-${process.pid}-${crypto.randomBytes(6).toString("hex")}`;
  const tempOutput = `${resolvedOutput}${suffix}`;
  const tempMeta = `${resolvedMeta}${suffix}`;
  let dumpProcess;
  let dumpExit;
  let publishedArchive = false;
  let encryption;

  try {
    const versionResult = await runCommand(tools.pg_dump, ["--version"], {
      env: pgEnv,
      secretsToRedact: secrets,
    });

    dumpProcess = spawn(
      tools.pg_dump,
      ["--format=custom", "--compress=6", "--no-password"],
      {
        env: pgEnv,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      },
    );

    dumpProcess.stderr.resume();

    dumpExit = new Promise((resolve, reject) => {
      dumpProcess.once("error", () => reject(new Error("pg_dump failed to start.")));
      dumpProcess.once("close", (code, signal) => resolve({ code, signal }));
    });

    encryption = encryptStreamToFile(dumpProcess.stdout, tempOutput, passphrase);
    const [encryptionStats, exitStatus] = await Promise.all([
      encryption,
      dumpExit,
    ]);

    if (exitStatus.code !== 0) {
      throw new Error(
        `pg_dump exited with ${exitStatus.code ?? exitStatus.signal}; diagnostics suppressed to protect credentials.`,
      );
    }

    const verification = await verifyBackup({
      inputPath: tempOutput,
      env: {
        ...env,
        BACKUP_ENCRYPTION_PASSPHRASE: passphrase,
        BACKUP_ENCRYPTION_PASSPHRASE_FILE: "",
      },
      clientTools: tools,
    });

    const metadata = buildSafeMetadata({
      encryptedBytes: encryptionStats.encryptedBytes,
      encryptedSha256: encryptionStats.encryptedSha256,
      plaintextSha256: encryptionStats.plaintextSha256,
      tocEntryCount: verification.tocEntryCount,
      pgDumpVersion: versionResult.stdout,
    });

    await writeFile(tempMeta, `${JSON.stringify(metadata, null, 2)}\n`, {
      encoding: "utf8",
      mode: 0o600,
    });

    // Exclusive publication: even a destination created after preflight is not overwritten.
    await link(tempOutput, resolvedOutput);
    publishedArchive = true;
    await link(tempMeta, resolvedMeta);
    await rm(tempOutput);
    await rm(tempMeta);

    return {
      created: true,
      outputPath: resolvedOutput,
      metadataPath: resolvedMeta,
      ...metadata,
    };
  } catch (error) {
    dumpProcess?.kill();
    await dumpExit?.catch(() => {});
    await encryption?.catch(() => {});
    if (publishedArchive) await rm(resolvedOutput, { force: true }).catch(() => {});
    await rm(tempOutput, { force: true }).catch(() => {});
    await rm(tempMeta, { force: true }).catch(() => {});
    throw new Error(redactSecrets(error?.message ?? String(error), secrets));
  }
}

async function runPsqlScalar(psqlBin, sql, { env, secretsToRedact }) {
  const result = await runCommand(
    psqlBin,
    ["-X", "--quiet", "--no-password", "--set", "ON_ERROR_STOP=1", "--tuples-only", "--no-align", "--command", sql],
    { env, secretsToRedact },
  );
  return result.stdout.trim();
}

export async function restoreBackup({
  inputPath,
  metadataPath,
  confirmTargetDb,
  noOwner = false,
  provisionMaintenanceRole = false,
  env = process.env,
  clientTools,
} = {}) {
  if (!inputPath) {
    throw new Error("restore requires --input <path>.");
  }
  const passphrase = await resolveEncryptionPassphrase(env);
  const { rawUrl, parsed: target } = validateRestoreTarget({ env, confirmTargetDb });
  const secrets = [
    passphrase,
    rawUrl,
    target.password,
    env.DATABASE_URL,
    env.BACKUP_SOURCE_DATABASE_URL,
  ].filter(Boolean);

  const tools = clientTools ?? resolvePostgresClientTools({ env });

  // Authenticate and verify archive integrity before touching the target database.
  const verified = await verifyBackup({
    inputPath,
    metadataPath,
    env,
    clientTools: tools,
  });
  if (verified.sourceDatabaseHash === crypto.createHash("sha256").update(target.database).digest("hex")) {
    throw new Error("Refusing to restore into a database with the source database name; choose a distinct isolated target.");
  }

  const pgEnv = buildLibpqEnvironment(target, env);

  // Refuse non-empty target databases to prevent accidental overwrites.
  const tableCountText = await runPsqlScalar(
    tools.psql,
    `SELECT
      (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
         AND n.nspname NOT LIKE 'pg_toast%' AND n.nspname NOT LIKE 'pg_temp%')
      + (SELECT count(*) FROM pg_namespace WHERE nspname NOT IN ('public', 'pg_catalog', 'information_schema')
         AND nspname NOT LIKE 'pg_toast%' AND nspname NOT LIKE 'pg_temp%')
      + (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public');`,
    { env: pgEnv, secretsToRedact: secrets },
  );
  const existingTableCount = Number(tableCountText);
  if (!Number.isInteger(existingTableCount) || existingTableCount > 0) {
    throw new Error(
      `Refusing to restore into non-empty database "${target.database}" (${existingTableCount} existing public tables). Create a fresh empty target database first.`,
    );
  }

  let provisionedMaintenanceRole = false;
  const roleState = await runPsqlScalar(
    tools.psql,
    `SELECT CASE
      WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_maintenance') THEN 'missing'
      WHEN EXISTS (
        SELECT 1 FROM pg_roles
        WHERE rolname = 'audit_maintenance'
          AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit)
      ) THEN 'unsafe'
      ELSE 'ok'
    END;`,
    { env: pgEnv, secretsToRedact: secrets },
  );

  if (roleState === "unsafe") {
    throw new Error(
      "Target cluster role audit_maintenance exists with unsafe attributes; refusing to restore.",
    );
  }
  if (roleState === "missing") {
    if (provisionMaintenanceRole) {
      await runPsqlScalar(tools.psql, MAINTENANCE_ROLE_SQL, {
        env: pgEnv,
        secretsToRedact: secrets,
      });
      provisionedMaintenanceRole = true;
    } else if (verified.referencesAuditMaintenance) {
      throw new Error(
        "Target cluster is missing the passwordless NOLOGIN role audit_maintenance referenced by this backup. Pre-provision it or pass --provision-maintenance-role.",
      );
    }
  }

  const restoreArgs = [
    "--single-transaction",
    "--exit-on-error",
    "--no-password",
    "--dbname",
    target.database,
    ...(noOwner ? ["--no-owner"] : []),
  ];

  await runDecryptedArchiveIntoCommand({
    inputPath,
    passphrase,
    command: tools.pg_restore,
    args: restoreArgs,
    env: pgEnv,
    secretsToRedact: secrets,
  });

  const postRestoreVerification = await verifyRestoredDatabase({ confirmTargetDb, env, clientTools: tools });
  return {
    restored: true,
    targetDatabase: target.database,
    tocEntryCount: verified.tocEntryCount,
    noOwner,
    provisionedMaintenanceRole,
    postRestoreVerification,
  };
}

const VERIFY_RESTORE_SQL = `
WITH public_tables AS (
  SELECT count(*)::int AS table_count
  FROM information_schema.tables
  WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
),
extensions AS (
  SELECT COALESCE(jsonb_agg(jsonb_build_object('name', extname, 'version', extversion) ORDER BY extname), '[]'::jsonb) AS items
  FROM pg_extension
),
triggers AS (
  SELECT
    EXISTS (
      SELECT 1 FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'audit_logs'
        AND t.tgname = 'audit_logs_append_only_guard'
        AND NOT t.tgisinternal
        AND t.tgenabled = 'O'
    ) AS audit_logs_guard,
    EXISTS (
      SELECT 1 FROM pg_trigger t
      JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relname = 'qc_workflow_events'
        AND t.tgname = 'qc_workflow_events_append_only_guard'
        AND NOT t.tgisinternal
        AND t.tgenabled = 'O'
    ) AS qc_workflow_events_guard
),
role_check AS (
  SELECT
    EXISTS (
      SELECT 1 FROM pg_roles
      WHERE rolname = 'audit_maintenance'
        AND NOT rolcanlogin
        AND NOT rolsuper
        AND NOT rolcreatedb
        AND NOT rolcreaterole
        AND NOT rolreplication
        AND NOT rolbypassrls
        AND NOT rolinherit
    ) AS role_safe,
    CASE
      WHEN to_regclass('public.audit_logs_id_seq') IS NOT NULL
        AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_maintenance')
      THEN has_sequence_privilege('audit_maintenance', 'public.audit_logs_id_seq', 'USAGE')
        AND has_sequence_privilege('audit_maintenance', 'public.audit_logs_id_seq', 'SELECT')
      ELSE false
    END AS sequence_grant,
    CASE
      WHEN to_regclass('public.audit_logs') IS NOT NULL
        AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_maintenance')
      THEN has_table_privilege('audit_maintenance', 'public.audit_logs', 'SELECT')
        AND has_table_privilege('audit_maintenance', 'public.audit_logs', 'INSERT')
        AND has_table_privilege('audit_maintenance', 'public.audit_logs', 'DELETE')
        AND has_column_privilege('audit_maintenance', 'public.audit_logs', 'changes', 'UPDATE')
      ELSE false
    END AS table_grant,
    CASE
      WHEN to_regprocedure('public.redact_audit_log(integer,jsonb)') IS NOT NULL
        AND to_regprocedure('public.delete_audit_log(integer,text)') IS NOT NULL
        AND to_regprocedure('public.record_audit_maintenance_approval(integer,text,text,text,text)') IS NOT NULL
        AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'audit_maintenance')
      THEN has_function_privilege('audit_maintenance', 'public.redact_audit_log(integer,jsonb)', 'EXECUTE')
        AND has_function_privilege('audit_maintenance', 'public.delete_audit_log(integer,text)', 'EXECUTE')
        AND has_function_privilege('audit_maintenance', 'public.record_audit_maintenance_approval(integer,text,text,text,text)', 'EXECUTE')
      ELSE false
    END AS function_grants
)
SELECT jsonb_build_object(
  'tableCount', (SELECT table_count FROM public_tables),
  'extensions', (SELECT items FROM extensions),
  'auditLogsGuard', (SELECT audit_logs_guard FROM triggers),
  'qcWorkflowEventsGuard', (SELECT qc_workflow_events_guard FROM triggers),
  'auditMaintenanceRoleSafe', (SELECT role_safe FROM role_check),
  'auditMaintenanceSequenceGrant', (SELECT sequence_grant FROM role_check),
  'auditMaintenanceTableGrant', (SELECT table_grant FROM role_check),
  'auditMaintenanceFunctionGrants', (SELECT function_grants FROM role_check)
)::text;
`.trim();

const SEQUENCE_HEALTH_SQL = `
DO $$
DECLARE
  rec record;
  seq_last bigint;
  seq_called boolean;
  max_val bigint;
  drifted text[] := ARRAY[]::text[];
BEGIN
  FOR rec IN
    SELECT
      n.nspname AS schema_name,
      t.relname AS table_name,
      a.attname AS column_name,
      s.relname AS sequence_name
    FROM pg_class s
    JOIN pg_namespace sn ON sn.oid = s.relnamespace
    JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
    JOIN pg_class t ON t.oid = d.refobjid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = d.refobjsubid
    WHERE s.relkind = 'S' AND n.nspname = 'public'
    ORDER BY t.relname, a.attname
  LOOP
    EXECUTE format('SELECT last_value, is_called FROM %I.%I', rec.schema_name, rec.sequence_name)
      INTO seq_last, seq_called;
    EXECUTE format('SELECT COALESCE(MAX(%I), 0)::bigint FROM %I.%I', rec.column_name, rec.schema_name, rec.table_name)
      INTO max_val;
    IF max_val > 0 AND ((seq_called AND seq_last < max_val) OR (NOT seq_called AND seq_last <= max_val)) THEN
      drifted := array_append(drifted, format('%s.%s (seq=%s called=%s max=%s)', rec.table_name, rec.column_name, seq_last, seq_called, max_val));
    END IF;
  END LOOP;
  IF array_length(drifted, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Sequence regression detected: %', array_to_string(drifted, ', ');
  END IF;
END
$$;
SELECT count(*)::int
FROM pg_class s
JOIN pg_depend d ON d.objid = s.oid AND d.classid = 'pg_class'::regclass AND d.deptype IN ('a', 'i')
JOIN pg_class t ON t.oid = d.refobjid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE s.relkind = 'S' AND n.nspname = 'public';
`.trim();

export async function verifyRestoredDatabase({
  confirmTargetDb,
  env = process.env,
  clientTools,
} = {}) {
  if (!env.RESTORE_TARGET_DATABASE_URL) {
    throw new Error("RESTORE_TARGET_DATABASE_URL must be set for verify-restore.");
  }
  const target = parsePostgresConnectionUrl(
    env.RESTORE_TARGET_DATABASE_URL,
    "RESTORE_TARGET_DATABASE_URL",
  );
  if (!confirmTargetDb || confirmTargetDb !== target.database) {
    throw new Error(
      `verify-restore requires --confirm-target-db matching "${target.database}".`,
    );
  }
  const secrets = [env.RESTORE_TARGET_DATABASE_URL, target.password].filter(Boolean);
  const tools = clientTools ?? resolvePostgresClientTools({ env });
  const pgEnv = buildLibpqEnvironment(target, env);

  const reportJson = await runPsqlScalar(tools.psql, VERIFY_RESTORE_SQL, {
    env: pgEnv,
    secretsToRedact: secrets,
  });
  const report = JSON.parse(reportJson);

  const sequenceCountText = await runPsqlScalar(tools.psql, SEQUENCE_HEALTH_SQL, {
    env: pgEnv,
    secretsToRedact: secrets,
  });
  report.verifiedSequenceCount = Number(sequenceCountText);

  const failures = [];
  if (!report.tableCount || report.tableCount < 1) {
    failures.push("no public tables found in restored database");
  }
  if (!report.auditLogsGuard) {
    failures.push("audit_logs_append_only_guard trigger is missing or disabled");
  }
  if (!report.qcWorkflowEventsGuard) {
    failures.push("qc_workflow_events_append_only_guard trigger is missing or disabled");
  }
  if (!report.auditMaintenanceRoleSafe) {
    failures.push("audit_maintenance role is missing or has unsafe attributes");
  }
  if (!report.auditMaintenanceSequenceGrant) {
    failures.push("audit_maintenance lacks USAGE, SELECT on public.audit_logs_id_seq");
  }
  if (!report.auditMaintenanceTableGrant) {
    failures.push("audit_maintenance lacks required privileges on public.audit_logs");
  }
  if (!report.auditMaintenanceFunctionGrants) {
    failures.push("audit_maintenance lacks EXECUTE grants on audit maintenance functions");
  }

  if (failures.length > 0) {
    throw new Error(`Post-restore verification failed: ${failures.join("; ")}`);
  }

  return {
    verified: true,
    targetDatabase: target.database,
    ...report,
  };
}

export function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    return { command: "help", flags: {} };
  }
  const allowedFlags = {
    backup: new Set(["--output"]),
    verify: new Set(["--input", "--metadata"]),
    restore: new Set(["--input", "--metadata", "--confirm-target-db", "--no-owner", "--provision-maintenance-role"]),
    "verify-restore": new Set(["--confirm-target-db"]),
  };
  if (!allowedFlags[command]) throw new Error("Unknown command; run with --help for usage.");
  const flags = {};
  const seen = new Set();
  for (let index = 0; index < rest.length; index += 1) {
    const token = rest[index];
    if (token === "--passphrase" || token.startsWith("--passphrase=")) {
      throw new Error(
        "Do not pass encryption passphrases on the command line; use BACKUP_ENCRYPTION_PASSPHRASE or BACKUP_ENCRYPTION_PASSPHRASE_FILE.",
      );
    }
    if (!allowedFlags[command].has(token) || seen.has(token)) {
      throw new Error("Unknown argument or duplicate flag; run with --help for usage.");
    }
    seen.add(token);
    if (token === "--no-owner") {
      flags.noOwner = true;
    } else if (token === "--provision-maintenance-role") {
      flags.provisionMaintenanceRole = true;
    } else if (token === "--output" || token === "--input" || token === "--metadata" || token === "--confirm-target-db") {
      const value = rest[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(`Flag ${token} requires a value.`);
      }
      const key = {
        "--output": "outputPath",
        "--input": "inputPath",
        "--metadata": "metadataPath",
        "--confirm-target-db": "confirmTargetDb",
      }[token];
      flags[key] = value;
      index += 1;
    } else {
      throw new Error("Unknown argument; run with --help for usage.");
    }
  }
  return { command, flags };
}

function usage() {
  return [
    "Usage: node scripts/src/postgres-backup.mjs <command> [options]",
    "",
    "Commands:",
    "  backup --output <file.pgdump.enc>",
    "  verify --input <file.pgdump.enc> [--metadata <file.meta.json>]",
    "  restore --input <file.pgdump.enc> --confirm-target-db <db> [--no-owner] [--provision-maintenance-role]",
    "  verify-restore --confirm-target-db <db>",
    "",
    "Environment:",
    "  BACKUP_SOURCE_DATABASE_URL or DATABASE_URL   Source PostgreSQL URL for backup",
    "  RESTORE_TARGET_DATABASE_URL                  Explicit isolated target URL for restore / verify-restore",
    "  BACKUP_ENCRYPTION_PASSPHRASE                 Passphrase (>= 16 chars) for AES-256-GCM encryption",
    "  BACKUP_ENCRYPTION_PASSPHRASE_FILE            Path to a file containing the passphrase (alternative)",
  ].join("\n");
}

async function runCli(argv = process.argv.slice(2)) {
  const { command, flags } = parseCliArgs(argv);
  if (command === "help") {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  let result;
  if (command === "backup") {
    result = await createBackup(flags);
  } else if (command === "verify") {
    result = await verifyBackup(flags);
  } else if (command === "restore") {
    result = await restoreBackup(flags);
  } else if (command === "verify-restore") {
    result = await verifyRestoredDatabase(flags);
  } else {
    throw new Error(`Unknown command "${command}". Run with --help for usage.`);
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => {
    const safeMessage = redactSecrets(error?.message ?? String(error), [
      process.env.DATABASE_URL,
      process.env.BACKUP_SOURCE_DATABASE_URL,
      process.env.RESTORE_TARGET_DATABASE_URL,
      process.env.BACKUP_ENCRYPTION_PASSPHRASE,
    ]);
    process.stderr.write(`postgres-backup error: ${safeMessage}\n`);
    process.exitCode = 1;
  });
}
