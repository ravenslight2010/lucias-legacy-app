import { spawnSync } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import path from "node:path";

const names = ["initdb", "pg_ctl", "createdb"];

function isExecutable(file) {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch { return false; }
}

/** Resolve one complete server-tool installation, not a client-only PATH. */
export function resolvePostgresTools({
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
  throw new Error("PostgreSQL server tools (initdb, pg_ctl, createdb) are unavailable; install server binaries or add their directory to PATH.");
}
