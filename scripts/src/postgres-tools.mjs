import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";

const serverToolNames = ["initdb", "pg_ctl", "createdb"];
const clientToolNames = ["pg_dump", "pg_restore", "psql"];

function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch { return false; }
}

function resolvePostgresBinarySet(names, description, {
  env = process.env,
  spawn = spawnSync,
  executable = isExecutable,
} = {}) {
  const config = spawn("pg_config", ["--bindir"], { env, encoding: "utf8", windowsHide: true });
  const configured = config.status === 0 && typeof config.stdout === "string"
    ? config.stdout.trim() : "";
  const directories = [
    ...(configured && path.isAbsolute(configured) ? [configured] : []),
    ...(env.PATH ?? env.Path ?? "").split(path.delimiter).filter(Boolean),
  ];
  const suffix = process.platform === "win32" ? ".exe" : "";
  for (const directory of new Set(directories)) {
    const tools = Object.fromEntries(names.map((name) => [name, path.resolve(directory, name + suffix)]));
    if (Object.values(tools).every(executable)) return tools;
  }
  throw new Error(`PostgreSQL ${description} (${names.join(", ")}) are unavailable; install them or add their directory to PATH.`);
}

/** Resolve one complete server-tool installation, not a client-only PATH. */
export function resolvePostgresTools(options = {}) {
  return resolvePostgresBinarySet(serverToolNames, "server tools", options);
}

/** Resolve one complete client-tool installation for backup, restore, and verification. */
export function resolvePostgresClientTools(options = {}) {
  return resolvePostgresBinarySet(clientToolNames, "client tools", options);
}
