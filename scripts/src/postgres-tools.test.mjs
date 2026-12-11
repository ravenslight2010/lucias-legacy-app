import assert from "node:assert/strict";
import test from "node:test";
import path from "node:path";
import { resolvePostgresClientTools, resolvePostgresTools } from "./postgres-tools.mjs";

const suffix = process.platform === "win32" ? ".exe" : "";
const toolsIn = (directory) => Object.fromEntries(
  ["initdb", "pg_ctl", "createdb"].map((name) => [name, path.join(directory, name + suffix)]),
);
const clientToolsIn = (directory) => Object.fromEntries(
  ["pg_dump", "pg_restore", "psql"].map((name) => [name, path.join(directory, name + suffix)]),
);
const server = path.resolve("fixture-server-bin");
const client = path.resolve("fixture-client-bin");
const available = new Set(Object.values(toolsIn(server)));

test("finds server binaries through pg_config even when they are absent from PATH", () => {
  const env = { PATH: client };
  const result = resolvePostgresTools({
    env,
    spawn: (command, args, options) => {
      assert.equal(command, "pg_config");
      assert.deepEqual(args, ["--bindir"]);
      assert.equal(options.env, env);
      return { status: 0, stdout: server + "\n" };
    },
    executable: (file) => available.has(file),
  });
  assert.deepEqual(result, toolsIn(server));
});

test("uses a complete PATH installation when pg_config is unavailable", () => {
  assert.deepEqual(resolvePostgresTools({
    env: { PATH: [client, server].join(path.delimiter) },
    spawn: () => ({ status: null, error: new Error("unavailable") }),
    executable: (file) => available.has(file),
  }), toolsIn(server));
});

test("does not mix a client-only pg_config directory with a different server version", () => {
  const clients = new Set([path.join(client, "createdb" + suffix)]);
  assert.deepEqual(resolvePostgresTools({
    env: { PATH: server },
    spawn: () => ({ status: 0, stdout: client }),
    executable: (file) => available.has(file) || clients.has(file),
  }), toolsIn(server));
});

test("fails explicitly without running a database tool when only client binaries exist", () => {
  assert.throws(() => resolvePostgresTools({
    env: { PATH: client },
    spawn: () => ({ status: 1 }),
    executable: (file) => file === path.join(client, "createdb" + suffix),
  }), /PostgreSQL server tools.*unavailable/);
});

test("resolves matching PostgreSQL client binaries for backup and restore", () => {
  const clientBinaries = new Set(Object.values(clientToolsIn(client)));
  assert.deepEqual(resolvePostgresClientTools({
    env: { PATH: client },
    spawn: () => ({ status: 1 }),
    executable: (file) => clientBinaries.has(file),
  }), clientToolsIn(client));
});

test("fails explicitly when PostgreSQL client binaries are incomplete", () => {
  assert.throws(() => resolvePostgresClientTools({
    env: { PATH: client },
    spawn: () => ({ status: 1 }),
    executable: (file) => file === path.join(client, "pg_dump" + suffix),
  }), /PostgreSQL client tools \(pg_dump, pg_restore, psql\) are unavailable/);
});
