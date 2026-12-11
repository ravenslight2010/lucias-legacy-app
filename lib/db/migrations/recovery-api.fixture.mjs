import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import pg from "pg";

// Called only with the URL created by the two-cluster recovery test. Never
// consult DATABASE_URL, PG*, test-mode overrides, or provider credentials.
export async function verifyRecoveryApi({ repoRoot, targetUrl, chooseLoopbackPort }) {
  const target = new URL(targetUrl);
  assert.equal(target.hostname, "127.0.0.1");
  assert.equal(target.pathname, "/backup_roundtrip_target");
  assert.notEqual(target.port, "");
  const admin = new pg.Pool({ connectionString: targetUrl, max: 1 });
  const password = randomBytes(24).toString("hex");
  const appUrl = new URL(targetUrl);
  appUrl.username = "recovery_app";
  appUrl.password = password;
  const ordinary = new pg.Pool({ connectionString: appUrl.href, max: 1 });
  let child;
  let exited;
  let spawnError;
  const startupEvents = [];
  try {
    // Only enable the pre-provisioned role after restore, with a synthetic secret.
    await admin.query(`ALTER ROLE recovery_app LOGIN PASSWORD '${password}'`);
    const identity = await ordinary.query(`
      SELECT current_user AS username, current_database() AS database,
        rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls,
        pg_has_role(current_user, 'audit_maintenance', 'MEMBER') AS maintenance,
        EXISTS (SELECT 1 FROM pg_class WHERE relnamespace = 'public'::regnamespace
          AND relowner = (SELECT oid FROM pg_roles WHERE rolname = current_user)) AS owns_objects
      FROM pg_roles WHERE rolname = current_user
    `);
    assert.deepEqual(identity.rows[0], {
      username: "recovery_app", database: "backup_roundtrip_target",
      rolsuper: false, rolcreatedb: false, rolcreaterole: false,
      rolreplication: false, rolbypassrls: false, maintenance: false, owns_objects: false,
    });

    // These privileges must come from restored ACLs, not test-time re-grants.
    for (const [table, id, column, original] of [
      ["audit_logs", 1006, "action", "backup_test_seed"],
      ["qc_workflow_events", 501, "event_type", "date-code-check"],
    ]) {
      for (const sql of [
        `UPDATE ${table} SET ${column} = 'tampered' WHERE id = ${id}`,
        `DELETE FROM ${table} WHERE id = ${id}`,
      ]) {
        await assert.rejects(() => ordinary.query(sql),
          (error) => error.code === "42501" && error.message.includes(`${table} is append-only`));
      }
      for (const sql of [
        `ALTER TABLE ${table} DISABLE TRIGGER USER`,
        `TRUNCATE TABLE ${table}`,
      ]) {
        await assert.rejects(() => ordinary.query(sql), { code: "42501" });
      }
      const row = await ordinary.query(`SELECT ${column} AS value FROM ${table} WHERE id = $1`, [id]);
      assert.equal(row.rows[0].value, original);
    }
    for (const sql of [
      "SET ROLE audit_maintenance",
      "SET session_replication_role = replica",
      "SELECT public.redact_audit_log(1006, '{}'::jsonb)",
      "SELECT public.delete_audit_log(1006, 'test')",
      "SELECT public.record_audit_maintenance_approval(1006, 'delete', 'test', 'test', 'test')",
    ]) {
      await assert.rejects(() => ordinary.query(sql), { code: "42501" });
    }
    await ordinary.query(`
      INSERT INTO qc_workflow_events (scope, event_type, operation_id, record_id, actor_id, payload)
      VALUES ('live', 'date-code-check', '22222222-2222-4222-8222-222222222222',
        'recovery-app-fixture', 'recovery-app', '{"pass":true}'::jsonb)
    `);
    await ordinary.query(`
      INSERT INTO audit_logs (scope, actor, action, resource, changes)
      VALUES ('live', 'recovery-app', 'recovery_app_insert', 'recovery-fixture', '{}'::jsonb)
    `);

    const port = await chooseLoopbackPort();
    const env = {};
    for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "HOME", "TEMP", "TMP", "TMPDIR"]) {
      if (process.env[key] !== undefined) env[key] = process.env[key];
    }
    const accessCode = randomBytes(24).toString("hex");
    Object.assign(env, {
      NODE_ENV: "test", APP_ENV: "test", PORT: String(port),
      DATABASE_URL: appUrl.href, AUTH_TOKEN_SECRET: randomBytes(32).toString("hex"),
      INITIAL_MANAGER_USERNAME: "recovery-manager", INITIAL_MANAGER_ACCESS_CODE: accessCode,
      DISABLE_BACKGROUND_AUXILIARY_SCHEDULERS: "1",
    });
    child = spawn(process.execPath, [
      path.join(repoRoot, "scripts/node_modules/tsx/dist/cli.mjs"),
      path.join(repoRoot, "artifacts/api-server/src/index.ts"),
    ], { cwd: repoRoot, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    exited = new Promise((resolve) => {
      child.once("error", (error) => { spawnError = error; });
      child.once("close", (code, signal) => resolve({ code, signal }));
    });
    // Keep only bounded, safe startup fields, never SQL, tokens or request bodies.
    let pending = "";
    child.stdout.on("data", (chunk) => {
      pending = (pending + chunk.toString()).slice(-32_000);
      const lines = pending.split("\n");
      pending = lines.pop();
      for (const line of lines) {
        try {
          const event = JSON.parse(line);
          if (event.stage) startupEvents.push({
            stage: event.stage, outcome: event.outcome, errorCode: event.errorCode,
          });
          if (startupEvents.length > 20) startupEvents.shift();
        } catch { /* Non-JSON diagnostics are not safe to retain. */ }
      }
    });
    child.stderr.resume();
    const base = `http://127.0.0.1:${port}/api`;
    async function request(route, { status = 200, token, body, method = "GET" } = {}) {
      const response = await fetch(`${base}${route}`, {
        method, signal: AbortSignal.timeout(5_000),
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      assert.equal(response.status, status, `${method} ${route}`);
      return status === 204 ? undefined : response.json();
    }
    const deadline = Date.now() + 45_000;
    let ready;
    while (Date.now() < deadline) {
      assert.ifError(spawnError);
      assert.equal(child.exitCode, null, `API exited: ${JSON.stringify(startupEvents)}`);
      try {
        const response = await fetch(`${base}/readyz`, { signal: AbortSignal.timeout(2_000) });
        ready = await response.json();
        if (response.status === 200) break;
      } catch { /* Wait for the listener; no fake database-ready mode. */ }
      await delay(100);
    }
    assert.equal(ready?.status, "ok", `API not ready: ${JSON.stringify(startupEvents)}`);
    for (const route of ["/readyz", "/healthz"]) {
      const health = await request(route);
      for (const check of ["process", "startup", "database", "auditProtection"]) {
        assert.equal(health.checks[check], "ok");
      }
    }
    assert.deepEqual(await request("/livez"), { status: "ok", probe: "liveness" });
    await request("/runs", { status: 401 });
    const credentials = { username: "recovery-manager", password: randomBytes(16).toString("hex") };
    const signup = await request("/auth/sign-up", {
      method: "POST", status: 201, body: { ...credentials, accessCode },
    });
    assert.equal(signup.user.role, "manager");
    const { token } = await request("/auth/sign-in", { method: "POST", body: credentials });
    assert.equal(typeof token, "string");
    const auditHistory = await request("/audit-logs", { token });
    assert.ok(auditHistory.logs.some((event) => event.id === 1006));
    const qcHistory = await request("/qc/history", { token });
    assert.ok(qcHistory.items.some((event) => event.id === 501));
    const runs = await request("/runs", { token });
    assert.ok(runs.some((run) => run.id === 1036 && run.inputs.product === "roundtrip-fixture"));
    const created = await request("/runs", {
      method: "POST", status: 201, token,
      body: {
        label: "Recovery API fixture", casesNeeded: 10, casesLeft: 10, skidsCompleted: 0,
        pizzasPerMin: "30", totalTimeSec: 60, batchesNeeded: "1",
        inputs: { product: "recovery-api-write" },
      },
    });
    assert.ok(created.id > 2001, "API insert must use the restored sequence high-water mark");
    assert.ok((await request("/runs", { token })).some((run) =>
      run.id === created.id && run.inputs.product === "recovery-api-write"));
    const persisted = await ordinary.query("SELECT inputs FROM production_runs WHERE id = $1", [created.id]);
    assert.equal(persisted.rows[0].inputs.product, "recovery-api-write");
    await request(`/runs/${created.id}`, { method: "DELETE", status: 204, token });
    assert.equal((await ordinary.query("SELECT id FROM production_runs WHERE id = $1", [created.id])).rowCount, 0);

    // Readiness must notice missing restored protections, not merely SELECT 1.
    for (const table of ["audit_logs", "qc_workflow_events"]) {
      try {
        await admin.query(`ALTER TABLE ${table} DISABLE TRIGGER ${table}_append_only_guard`);
        const degraded = await request("/readyz", { status: 503 });
        assert.equal(degraded.checks.database, "ok");
        assert.equal(degraded.checks.auditProtection, "error");
        assert.equal((await request("/livez")).status, "ok");
      } finally {
        await admin.query(`ALTER TABLE ${table} ENABLE TRIGGER ${table}_append_only_guard`);
      }
      assert.equal((await request("/readyz")).checks.auditProtection, "ok");
    }
  } finally {
    if (child && child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 7_000);
      try { await exited; } finally { clearTimeout(timer); }
    }
    await ordinary.end();
    await admin.end();
  }
}
