#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { resolvePostgresTools } from "./postgres-tools.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const databaseName = `api_load_test_${randomBytes(8).toString("hex")}`;
const password = "api-load-ci";
let postgresDirectory;
let postgresStarted = false;
let postgresTools;

function assertDevelopmentOnly() {
  if (
    process.env.REPLIT_DEPLOYMENT === "1"
    || /^(production|prod)$/iu.test(process.env.APP_ENV ?? "")
    || process.env.NODE_ENV === "production"
  ) {
    throw new Error("Refusing to run the API workload test in a production environment.");
  }
}

function cleanEnvironment(extra = {}) {
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (/(?:SECRET|PASSWORD|TOKEN|PRIVATE_KEY|CREDENTIAL|API_KEY|PRODUCTION|WEBHOOK|(?:SIGNUP|ACCESS|RECOVERY)_?CODE)|^PROD_|^GIT_URL$/iu.test(key)) {
      delete environment[key];
    }
  }
  for (const key of [
    "REPLIT_DEPLOYMENT",
    "REPLIT_ENVIRONMENT",
    "REPLIT_DEPLOYMENT_ID",
    "REPLIT_DEPLOYMENT_TYPE",
    "DATABASE_URL",
  ]) {
    delete environment[key];
  }
  return {
    ...environment,
    NODE_ENV: "test",
    APP_ENV: "test",
    ...extra,
  };
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    stdio: "pipe",
    ...options,
  });
  if (result.error || result.status !== 0) {
    throw new Error(`Isolated API workload setup failed while running ${path.basename(command)}.`);
  }
  return result;
}

async function unusedLoopbackPort() {
  const server = createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  await new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  });
  return address.port;
}

async function stopPostgres() {
  if (!postgresStarted || !postgresDirectory) return;
  spawnSync(postgresTools.pg_ctl, ["-D", path.join(postgresDirectory, "data"), "-m", "immediate", "-w", "stop"], {
    cwd: root,
    encoding: "utf8",
    stdio: "ignore",
  });
  postgresStarted = false;
}

async function main() {
  assertDevelopmentOnly();
  postgresTools = resolvePostgresTools({ env: cleanEnvironment() });
  postgresDirectory = await mkdtemp(path.join(tmpdir(), "api-load-postgres-"));
  const dataDirectory = path.join(postgresDirectory, "data");
  const passwordFile = path.join(postgresDirectory, "initdb-password");
  const logFile = path.join(postgresDirectory, "postgres.log");
  const port = await unusedLoopbackPort();
  const metricsPath = path.resolve(root, "generated-artifacts/api-load-workload/metrics.json");
  const databaseUrl = `postgres://postgres:${password}@127.0.0.1:${port}/${databaseName}`;

  await writeFile(passwordFile, `${password}\n`, { mode: 0o600 });
  await chmod(passwordFile, 0o600);
  run(postgresTools.initdb, [
    "-D", dataDirectory,
    "--no-locale",
    "--encoding=UTF8",
    "--username=postgres",
    `--pwfile=${passwordFile}`,
    "--auth-local=trust",
    "--auth-host=scram-sha-256",
  ], { env: cleanEnvironment() });
  run(postgresTools.pg_ctl, [
    "-D", dataDirectory,
    "-l", logFile,
    "-o", `-h 127.0.0.1 -p ${port} -c listen_addresses=127.0.0.1 -c unix_socket_directories=${postgresDirectory}`,
    "-w", "-t", "30", "start",
  ], { env: cleanEnvironment() });
  postgresStarted = true;

  const pgEnvironment = cleanEnvironment({ PGPASSWORD: password, PGHOST: "127.0.0.1", PGPORT: String(port), PGUSER: "postgres" });
  run(postgresTools.createdb, ["--host=127.0.0.1", `--port=${port}`, "--username=postgres", databaseName], {
    env: pgEnvironment,
  });

  const testEnvironment = cleanEnvironment({
    DATABASE_URL: databaseUrl,
    AUTH_TOKEN_SECRET: "api-load-workload-test-only",
    API_LOAD_TEST_DISPOSABLE_DB: "1",
    API_LOAD_TEST_RUNNER: "1",
    API_LOAD_TEST_POSTGRES_PORT: String(port),
    API_LOAD_TEST_METRICS_PATH: metricsPath,
    DATABASE_POOL_MAX: "10",
    E2E_TEST_DB: "1",
    E2E_APPROVED_DESTRUCTIVE_MODE: "1",
    IMPORT_GOLD_ENABLED: "false",
    IMPORT_GOLD_LOCAL_ENABLED: "false",
  });

  run("bash", ["scripts/src/run-project-pnpm.sh", "--filter", "@workspace/db", "run", "push-force"], {
    env: testEnvironment,
  });

  const test = spawnSync("bash", [
    "scripts/src/run-project-pnpm.sh",
    "--filter", "@workspace/api-server",
    "exec", "vitest", "run", "--config", "vitest.api-load.config.ts",
  ], {
    cwd: root,
    env: testEnvironment,
    encoding: "utf8",
    stdio: "inherit",
  });
  if (test.error || test.status !== 0) {
    throw new Error("The isolated API workload test failed.");
  }
  console.log(`Synthetic workload evidence: ${path.relative(root, metricsPath)}`);
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : "The isolated API workload test failed.");
  process.exitCode = 1;
} finally {
  await stopPostgres();
  if (postgresDirectory) {
    await rm(postgresDirectory, { recursive: true, force: true });
  }
}
