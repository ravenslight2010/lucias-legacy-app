// Restores a backup's DATA into the database the app is using, in one
// transaction. Tables, triggers and permissions stay as they are, so the backup
// must come from the same database layout. Used by the in-app restore.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { createReadStream } from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import {
  buildLibpqEnvironment,
  deriveKey,
  parsePostgresConnectionUrl,
  readEnvelopeParts,
  resolveEncryptionPassphrase,
  verifyBackup,
} from "./postgres-backup.mjs";
import { resolvePostgresClientTools } from "./postgres-tools.mjs";

export class RestoreRejected extends Error {}

async function* decrypt(inputPath, passphrase) {
  const envelope = await readEnvelopeParts(inputPath);
  const decipher = crypto.createDecipheriv("aes-256-gcm", deriveKey(passphrase, envelope.salt), envelope.iv);
  decipher.setAAD(envelope.header);
  decipher.setAuthTag(envelope.authTag);
  for await (const chunk of createReadStream(inputPath, { start: envelope.ciphertextStart, end: envelope.ciphertextEnd })) {
    yield decipher.update(chunk);
  }
  yield decipher.final();
}

function exitOf(child) {
  const exit = new Promise((resolve, reject) => {
    child.once("error", () => reject(new Error("PostgreSQL client failed to start.")));
    child.once("close", resolve);
  });
  exit.catch(() => {});
  return exit;
}

/** The archive's public-schema rows as SQL, produced without writing plaintext to disk. */
function dataSql(tools, env, inputPath, passphrase) {
  const child = spawn(tools.pg_restore, ["--data-only", "--schema=public", "--no-owner", "--file=-"], {
    env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
  });
  const exit = exitOf(child);
  const fed = pipeline(Readable.from(decrypt(inputPath, passphrase)), child.stdin);
  fed.catch(() => {});
  return {
    child,
    async done() {
      await fed;
      if (await exit !== 0) throw new Error("The backup could not be read.");
    },
  };
}

const layoutKey = (table, columns) => `${table}(${[...columns].sort().join(",")})`;
const unquote = (name) => name.trim().replace(/^"(.*)"$/u, "$1");

async function archiveLayout(tools, env, inputPath, passphrase) {
  const sql = dataSql(tools, env, inputPath, passphrase);
  const layout = new Set();
  let inCopy = false;
  for await (const line of readline.createInterface({ input: sql.child.stdout, crlfDelay: Infinity })) {
    if (inCopy) {
      inCopy = line !== "\\.";
      continue;
    }
    const copy = /^COPY public\.("[^"]+"|\w+) \((.*)\) FROM stdin;$/u.exec(line);
    if (copy) {
      inCopy = true;
      layout.add(layoutKey(unquote(copy[1]), copy[2].split(",").map(unquote)));
    }
  }
  await sql.done();
  return layout;
}

function psql(tools, env, args) {
  const child = spawn(tools.psql, ["-X", "--quiet", "--no-password", "--set", "ON_ERROR_STOP=1", ...args], {
    env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true,
  });
  const exit = exitOf(child);
  let stdout = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stdin.on("error", () => {});
  return { child, exit, output: () => stdout };
}

async function queryJson(tools, env, sql) {
  const query = psql(tools, env, ["--tuples-only", "--no-align", "--file=-"]);
  // An empty search_path makes PostgreSQL schema-qualify the names it reports.
  query.child.stdin.end(`SET search_path = '';\n${sql};\n`);
  if (await query.exit !== 0) throw new Error("The database could not be read.");
  return JSON.parse(query.output().trim() || "null") ?? [];
}

const liveTables = (tools, env) => queryJson(tools, env, `
    SELECT json_agg(json_build_object('table', table_name, 'columns', columns)) FROM (
      SELECT c.table_name, json_agg(c.column_name) AS columns
      FROM information_schema.columns c
      JOIN information_schema.tables t USING (table_schema, table_name)
      WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE' AND c.is_generated = 'NEVER'
      GROUP BY c.table_name
    ) AS layout`);

const liveForeignKeys = (tools, env) => queryJson(tools, env, `
  SELECT json_agg(json_build_object(
    'table', conrelid::pg_catalog.regclass::text,
    'name', pg_catalog.quote_ident(conname),
    'definition', pg_catalog.pg_get_constraintdef(oid)))
  FROM pg_catalog.pg_constraint
  WHERE contype = 'f' AND connamespace = 'public'::pg_catalog.regnamespace`);

const quoted = (table) => `public."${table.replaceAll('"', '""')}"`;

/**
 * Rows arrive in no particular order, so links between tables are removed for
 * the load and re-added (and re-checked) before the commit.
 */
function prelude(tables, foreignKeys) {
  return [
    "BEGIN;",
    "SET LOCAL lock_timeout = '30s';",
    "CREATE TEMP TABLE kept_epoch ON COMMIT DROP AS SELECT scope, epoch FROM public.data_reset;",
    "CREATE TEMP TABLE kept_cursor ON COMMIT DROP AS SELECT scope, cursor FROM public.sync_outbox_cursors;",
    ...foreignKeys.map((key) => `ALTER TABLE ${key.table} DROP CONSTRAINT ${key.name};`),
    ...tables.map((table) => `ALTER TABLE ${quoted(table)} DISABLE TRIGGER USER;`),
    `TRUNCATE TABLE ${tables.map(quoted).join(", ")};`,
    "",
  ].join("\n");
}

// Sync counters only move forward, so no device can mistake restored data for data it already has.
function epilogue(tables, foreignKeys) {
  return [
    "",
    ...tables.map((table) => `ALTER TABLE ${quoted(table)} ENABLE TRIGGER USER;`),
    // Everyone signs in again.
    "DELETE FROM public.auth_sessions;",
    ...foreignKeys.map((key) => `ALTER TABLE ${key.table} ADD CONSTRAINT ${key.name} ${key.definition};`),
    "DELETE FROM public.sync_outbox_events;",
    `INSERT INTO public.sync_outbox_cursors (scope, cursor) SELECT scope, cursor FROM pg_temp.kept_cursor
      ON CONFLICT (scope) DO UPDATE SET cursor = GREATEST(public.sync_outbox_cursors.cursor, EXCLUDED.cursor);`,
    "UPDATE public.sync_outbox_cursors SET cursor = cursor + 1;",
    `INSERT INTO public.data_reset (scope, epoch) SELECT scope, epoch FROM pg_temp.kept_epoch
      ON CONFLICT (scope) DO UPDATE SET epoch = GREATEST(public.data_reset.epoch, EXCLUDED.epoch);`,
    "INSERT INTO public.data_reset (scope, epoch) VALUES ('live', 0), ('sandbox', 0), ('database-restore', 0) ON CONFLICT (scope) DO NOTHING;",
    "UPDATE public.data_reset SET epoch = epoch + 1, reset_at = now();",
    "COMMIT;",
    "",
  ].join("\n");
}

const write = (stream, chunk) => new Promise((resolve, reject) => {
  stream.write(chunk, (error) => (error ? reject(error) : resolve()));
});

export async function restoreDataInPlace({ inputPath, env = process.env, clientTools } = {}) {
  const passphrase = await resolveEncryptionPassphrase(env);
  const target = parsePostgresConnectionUrl(env.DATABASE_URL, "DATABASE_URL");
  const tools = clientTools ?? resolvePostgresClientTools({ env });
  const pgEnv = buildLibpqEnvironment(target, env);
  try {
    await verifyBackup({ inputPath, env, clientTools: tools });
  } catch {
    throw new RestoreRejected("Wrong passphrase, or the file is damaged or is not a backup.");
  }

  const live = await liveTables(tools, pgEnv);
  const archive = await archiveLayout(tools, pgEnv, inputPath, passphrase);
  const expected = live.map(({ table, columns }) => layoutKey(table, columns));
  if (expected.length !== archive.size || !expected.every((key) => archive.has(key))) {
    throw new RestoreRejected("This backup is from a different app version, so it cannot be restored here.");
  }

  const tables = live.map(({ table }) => table);
  const foreignKeys = await liveForeignKeys(tools, pgEnv);
  const session = psql(tools, pgEnv, ["--file=-"]);
  const sql = dataSql(tools, pgEnv, inputPath, passphrase);
  try {
    await write(session.child.stdin, prelude(tables, foreignKeys));
    for await (const chunk of sql.child.stdout) await write(session.child.stdin, chunk);
    await sql.done();
    // COMMIT is sent only after the whole archive decrypted and authenticated.
    session.child.stdin.end(epilogue(tables, foreignKeys));
    if (await session.exit !== 0) throw new Error("The database rejected the restore.");
  } catch (error) {
    sql.child.kill();
    session.child.kill();
    await session.exit.catch(() => {});
    throw new Error(`Restore failed and nothing was changed. ${error.message}`);
  }
  return { restored: true, tables: tables.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputPath = process.argv[2];
  restoreDataInPlace({ inputPath }).then(
    (result) => process.stdout.write(JSON.stringify(result)),
    (error) => {
      // Messages above are written for the operator and contain no connection details.
      const safe = error instanceof RestoreRejected || error.message.startsWith("Restore failed");
      process.stdout.write(JSON.stringify({ error: safe ? error.message : "Restore failed and nothing was changed." }));
      process.exitCode = 1;
    },
  );
}
