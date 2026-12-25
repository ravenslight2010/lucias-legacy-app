import { appendFileSync, mkdirSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { resolvePostgresTools } from "./postgres-tools.mjs";

function run(file, args) {
  const result = spawnSync(file, args, {
    encoding: "utf8",
    stdio: "inherit",
    windowsHide: true,
    timeout: 90_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${path.basename(file)} exited with status ${result.status ?? "unknown"}.`);
  }
}

function availablePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("Could not allocate a loopback PostgreSQL port."));
        return;
      }
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

function assertWindowsRunner() {
  if (process.platform !== "win32" || process.env.GITHUB_ACTIONS !== "true") {
    throw new Error("The Windows browser database helper is restricted to GitHub-hosted Windows runners.");
  }
  if (!process.env.RUNNER_TEMP || !process.env.GITHUB_ENV) {
    throw new Error("The GitHub runner temp directory and environment file are required.");
  }
}

function databaseDirectory() {
  const run = process.env.GITHUB_RUN_ID;
  const attempt = process.env.GITHUB_RUN_ATTEMPT;
  const lane = (process.env.BROWSER_LANE ?? "browser")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");
  if (!run || !attempt) throw new Error("GitHub run identity is required.");
  return path.join(process.env.RUNNER_TEMP, `browser-postgres-${run}-${attempt}-${lane}`);
}

async function start() {
  assertWindowsRunner();
  const tools = resolvePostgresTools();
  const root = databaseDirectory();
  const data = path.join(root, "data");
  const log = path.join(root, "postgres.log");
  const port = await availablePort();
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });

  run(tools.initdb, [
    "-D", data,
    "--username=postgres",
    "--auth-local=trust",
    "--auth-host=trust",
    "--no-locale",
    "--encoding=UTF8",
    "--no-instructions",
  ]);
  run(tools.pg_ctl, [
    "-D", data,
    "-l", log,
    "-o", `-h 127.0.0.1 -p ${port} -c listen_addresses=127.0.0.1`,
    "-w", "start",
  ]);
  run(tools.createdb, [
    "--host=127.0.0.1",
    `--port=${port}`,
    "--username=postgres",
    "run_calc_e2e",
  ]);

  appendFileSync(process.env.GITHUB_ENV, [
    `PGDATA=${data}`,
    `DATABASE_URL=postgresql://postgres@127.0.0.1:${port}/run_calc_e2e`,
    "",
  ].join("\n"));
  console.log("Started an isolated PostgreSQL cluster for this Windows browser lane.");
}

function stop() {
  assertWindowsRunner();
  const data = process.env.PGDATA;
  if (!data) {
    console.log("No Windows browser PostgreSQL cluster was started.");
    return;
  }
  const tools = resolvePostgresTools();
  const result = spawnSync(tools.pg_ctl, ["-D", data, "-m", "fast", "-w", "stop"], {
    encoding: "utf8",
    stdio: "inherit",
    windowsHide: true,
    timeout: 90_000,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`pg_ctl exited with status ${result.status ?? "unknown"} during cleanup.`);
  }
  rmSync(path.dirname(data), { recursive: true, force: true });
  console.log("Stopped and removed the isolated Windows browser PostgreSQL cluster.");
}

try {
  if (process.argv[2] === "start") await start();
  else if (process.argv[2] === "stop") stop();
  else throw new Error("Usage: start-windows-browser-postgres.mjs <start|stop>");
} catch (error) {
  console.error(error instanceof Error ? error.message : "Windows browser PostgreSQL setup failed.");
  process.exitCode = 1;
}
