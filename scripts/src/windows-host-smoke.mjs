import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { access } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = fileURLToPath(new URL("../../", import.meta.url));
const apiRoot = path.join(workspaceRoot, "artifacts", "api-server");
const webRoot = path.join(workspaceRoot, "artifacts", "run-calculator");
const apiEntry = path.join(apiRoot, "dist", "index.mjs");
const viteEntry = path.join(webRoot, "node_modules", "vite", "bin", "vite.js");

async function unusedLoopbackPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForProbe(child, url, accepts, label) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`${label} process exited before its probe responded.`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(2_000) });
      const body = await response.text();
      if (accepts(response, body)) return { response, body };
    } catch {
      // The process may still be starting; retry until the bounded deadline.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${label} probe did not respond within 30 seconds.`);
}

async function stopChild(child) {
  if (!child || child.exitCode !== null) return;
  child.kill("SIGTERM");
  const exited = Promise.race([
    once(child, "exit"),
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  await exited;
  if (child.exitCode === null && process.platform === "win32") {
    spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  }
  if (child.exitCode === null) child.kill("SIGKILL");
}

assert.equal(process.platform, "win32", "This smoke test is intended for the Windows CI runner.");
await access(apiEntry).catch(() => {
  throw new Error("Production API build output is missing.");
});
await access(viteEntry).catch(() => {
  throw new Error("Vite preview executable is missing.");
});

const apiPort = await unusedLoopbackPort();
let webPort = await unusedLoopbackPort();
while (webPort === apiPort) webPort = await unusedLoopbackPort();

const syntheticSessionSecret = "windows-loopback-test-only-session-secret";
const runtimeEnvironment = Object.fromEntries(
  ["PATH", "PATHEXT", "SystemRoot", "WINDIR", "TEMP", "TMP", "USERPROFILE", "APPDATA", "LOCALAPPDATA"]
    .filter((name) => process.env[name] !== undefined)
    .map((name) => [name, process.env[name]]),
);
const api = spawn(process.execPath, [apiEntry], {
  cwd: apiRoot,
  env: {
    ...runtimeEnvironment,
    NODE_ENV: "production",
    PORT: String(apiPort),
    DATABASE_URL: "postgresql://invalid:invalid@127.0.0.1:1/windows_smoke",
    SESSION_SECRET: syntheticSessionSecret,
    AUTH_TOKEN_SECRET: syntheticSessionSecret,
    LOCAL_AI_BASE_URL: "",
    CLOUD_AI_API_KEY: "",
  },
  stdio: "ignore",
});
const web = spawn(process.execPath, [
  viteEntry, "preview", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort",
], {
  cwd: webRoot,
  env: { ...runtimeEnvironment, NODE_ENV: "production", PORT: String(webPort) },
  stdio: "ignore",
});

try {
  const webProbe = await waitForProbe(
    web,
    `http://127.0.0.1:${webPort}/`,
    (response, body) => response.status === 200 && /<html[\s>]/i.test(body),
    "Production web",
  );
  assert.equal(webProbe.response.status, 200);

  const liveProbe = await waitForProbe(
    api,
    `http://127.0.0.1:${apiPort}/api/livez`,
    (response, body) => response.status === 200 && body.includes('"status":"ok"'),
    "API liveness",
  );
  assert.equal(liveProbe.response.status, 200);

  const readyProbe = await waitForProbe(
    api,
    `http://127.0.0.1:${apiPort}/api/readyz`,
    (response, body) => {
      if (response.status !== 200 && response.status !== 503) return false;
      const payload = JSON.parse(body);
      return ["ok", "starting", "degraded"].includes(payload.status);
    },
    "API readiness",
  );
  assert.ok([200, 503].includes(readyProbe.response.status),
    "Readiness endpoint must return a well-formed response. Database-backed 200 is checked in Linux integration tests and the Windows SYSTEM startup simulation.");
  console.log("Windows production loopback smoke passed: web 200, API liveness 200, readiness endpoint responded.");
} finally {
  await Promise.all([stopChild(web), stopChild(api)]);
}
