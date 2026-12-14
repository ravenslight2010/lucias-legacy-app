import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import path from "node:path";
import pg from "pg";

function assertLoopbackDatabaseUrl(rawUrl, expectedDatabaseName) {
  const parsed = new URL(rawUrl);
  assert.equal(parsed.hostname, "127.0.0.1");
  assert.equal(parsed.pathname, `/${expectedDatabaseName}`);
  assert.notEqual(parsed.port, "");
  return parsed;
}

async function startIsolatedApi({ repoRoot, databaseUrl, chooseLoopbackPort, accessCode, authSecret }) {
  const port = await chooseLoopbackPort();
  const env = {};
  for (const key of ["PATH", "Path", "SystemRoot", "SYSTEMROOT", "WINDIR", "HOME", "TEMP", "TMP", "TMPDIR"]) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  Object.assign(env, {
    NODE_ENV: "test",
    APP_ENV: "test",
    PORT: String(port),
    DATABASE_URL: databaseUrl,
    AUTH_TOKEN_SECRET: authSecret,
    INITIAL_MANAGER_USERNAME: "pitr-manager",
    INITIAL_MANAGER_ACCESS_CODE: accessCode,
    DISABLE_BACKGROUND_AUXILIARY_SCHEDULERS: "1",
  });

  const child = spawn(
    process.execPath,
    [
      path.join(repoRoot, "scripts/node_modules/tsx/dist/cli.mjs"),
      path.join(repoRoot, "artifacts/api-server/src/index.ts"),
    ],
    { cwd: repoRoot, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true },
  );

  let spawnError;
  const exited = new Promise((resolve) => {
    child.once("error", (error) => { spawnError = error; });
    child.once("close", (code, signal) => resolve({ code, signal }));
  });

  const startupEvents = [];
  let pending = "";
  child.stdout.on("data", (chunk) => {
    pending = (pending + chunk.toString()).slice(-32_000);
    const lines = pending.split("\n");
    pending = lines.pop();
    for (const line of lines) {
      try {
        const event = JSON.parse(line);
        if (event.stage) {
          startupEvents.push({
            stage: event.stage,
            outcome: event.outcome,
            errorCode: event.errorCode,
          });
        }
        if (startupEvents.length > 20) startupEvents.shift();
      } catch {
        /* Non-JSON diagnostics are not safe to retain. */
      }
    }
  });
  child.stderr.resume();

  const base = `http://127.0.0.1:${port}/api`;
  const stop = async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGTERM");
      const timer = setTimeout(() => child.kill("SIGKILL"), 7_000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    }
  };

  try {
    const deadline = Date.now() + 45_000;
    let ready;
    while (Date.now() < deadline) {
      assert.ifError(spawnError);
      assert.equal(child.exitCode, null, `API exited: ${JSON.stringify(startupEvents)}`);
      try {
        const response = await fetch(`${base}/readyz`, { signal: AbortSignal.timeout(2_000) });
        ready = await response.json();
        if (response.status === 200) break;
      } catch {
        /* Wait for the listener; no fake database-ready mode. */
      }
      await delay(100);
    }
    assert.equal(ready?.status, "ok", `API not ready: ${JSON.stringify(startupEvents)}`);
  } catch (error) {
    await stop();
    throw error;
  }

  async function request(route, { status = 200, token, body, method = "GET" } = {}) {
    const response = await fetch(`${base}${route}`, {
      method,
      signal: AbortSignal.timeout(5_000),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assert.equal(response.status, status, `${method} ${route}`);
    const data = status === 204 ? undefined : await response.json();
    return { status: response.status, headers: response.headers, data };
  }

  return { base, request, stop };
}

// Exercises a full two-cluster point-in-time recovery where a synthetic device
// synced post-backup state (T1) and holds unsynchronized edits newer than the
// restored snapshot (T0). Never consults configured DATABASE_URL or PG* vars.
export async function verifyPitrStaleDeviceRecovery({
  repoRoot,
  sourceUrl,
  targetUrl,
  chooseLoopbackPort,
  createBackupAtT0,
  restoreBackupToTarget,
}) {
  assertLoopbackDatabaseUrl(sourceUrl, "pitr_stale_device_source");
  assertLoopbackDatabaseUrl(targetUrl, "pitr_stale_device_target");

  const DATE = "2026-12-11";
  const RUN_ID = "run-pitr-1";
  const OFFLINE_RUN_ID = "run-pitr-offline";
  const T0_META = 1_765_418_400_000;
  const T1_META = T0_META + 120_000;
  const accessCode = randomBytes(24).toString("hex");
  const authSecret = randomBytes(32).toString("hex");
  const credentials = { username: "pitr-manager", password: randomBytes(16).toString("hex") };

  const sourceAdmin = new pg.Pool({ connectionString: sourceUrl, max: 1 });
  const sourcePassword = randomBytes(24).toString("hex");
  const sourceAppUrl = new URL(sourceUrl);
  sourceAppUrl.username = "recovery_app";
  sourceAppUrl.password = sourcePassword;

  let sourceApi;
  let targetApi;
  let targetAdmin;
  let targetOrdinary;

  let snapshotIdT0;
  let canonicalRevisionT0;
  let snapshotIdT1;
  let canonicalRevisionT1;

  try {
    await sourceAdmin.query(`ALTER ROLE recovery_app LOGIN PASSWORD '${sourcePassword}'`);
    sourceApi = await startIsolatedApi({
      repoRoot,
      databaseUrl: sourceAppUrl.href,
      chooseLoopbackPort,
      accessCode,
      authSecret,
    });

    const signup = await sourceApi.request("/auth/sign-up", {
      method: "POST",
      status: 201,
      body: { ...credentials, accessCode },
    });
    assert.equal(signup.data.user.role, "manager");
    const sourceSignIn = await sourceApi.request("/auth/sign-in", {
      method: "POST",
      body: credentials,
    });
    const sourceToken = sourceSignIn.data.token;

    // 1. Establish Snapshot T0 on the source database before taking the backup.
    const initialRead = await sourceApi.request(`/sync/today?today=${DATE}`, { token: sourceToken });
    const emptySnapshotId = initialRead.headers.get("X-Sync-Snapshot");
    assert.match(String(emptySnapshotId), /^[a-f0-9]{64}$/);

    const t0Write = await sourceApi.request(`/sync/today?today=${DATE}`, {
      method: "PUT",
      token: sourceToken,
      body: {
        senderId: "device-primary-t0",
        payload: {
          syncVersion: 1,
          completeness: "complete",
          baseSnapshotId: emptySnapshotId,
          dayState: {
            date: DATE,
            runs: [
              { id: RUN_ID, brand: "Lucia", flavor: "Cheese", metaUpdatedAt: T0_META },
            ],
          },
          runValues: {
            [RUN_ID]: { casesNeeded: 100, casesLeft: 100, skidsCompleted: 0, pizzasPerMin: 30 },
          },
          runValuesUpdatedAt: { [RUN_ID]: T0_META },
        },
      },
    });
    assert.equal(t0Write.data.partialFallback, undefined);
    snapshotIdT0 = t0Write.data.snapshotId;
    canonicalRevisionT0 = t0Write.data.canonicalRevision;
    assert.match(String(snapshotIdT0), /^[a-f0-9]{64}$/);
    assert.equal(canonicalRevisionT0, 1);

    // 2. Take and verify the encrypted point-in-time backup at T0.
    await createBackupAtT0();

    // 3. Advance the source database to T1 (post-backup writes absent from the T0 archive).
    const t1Write = await sourceApi.request(`/sync/today?today=${DATE}`, {
      method: "PUT",
      token: sourceToken,
      body: {
        senderId: "device-stale-a",
        payload: {
          syncVersion: 1,
          completeness: "complete",
          baseSnapshotId: snapshotIdT0,
          dayState: {
            date: DATE,
            runs: [
              { id: RUN_ID, brand: "Lucia", flavor: "Cheese", metaUpdatedAt: T1_META },
            ],
          },
          runValues: {
            [RUN_ID]: { casesNeeded: 120, casesLeft: 120, skidsCompleted: 0, pizzasPerMin: 30 },
          },
          runValuesUpdatedAt: { [RUN_ID]: T1_META },
        },
      },
    });
    assert.equal(t1Write.data.partialFallback, undefined);
    snapshotIdT1 = t1Write.data.snapshotId;
    canonicalRevisionT1 = t1Write.data.canonicalRevision;
    assert.notEqual(snapshotIdT1, snapshotIdT0);
    assert.equal(canonicalRevisionT1, 2);

    await sourceApi.stop();
    sourceApi = undefined;

    // 4. Restore the T0 archive into the isolated target cluster and boot the real API.
    await restoreBackupToTarget();

    targetAdmin = new pg.Pool({ connectionString: targetUrl, max: 1 });
    const targetPassword = randomBytes(24).toString("hex");
    await targetAdmin.query(`ALTER ROLE recovery_app LOGIN PASSWORD '${targetPassword}'`);
    const targetAppUrl = new URL(targetUrl);
    targetAppUrl.username = "recovery_app";
    targetAppUrl.password = targetPassword;
    targetOrdinary = new pg.Pool({ connectionString: targetAppUrl.href, max: 1 });

    targetApi = await startIsolatedApi({
      repoRoot,
      databaseUrl: targetAppUrl.href,
      chooseLoopbackPort,
      accessCode,
      authSecret: randomBytes(32).toString("hex"),
    });

    // The synthetic manager created before T0 is present in the restored database.
    const targetSignIn = await targetApi.request("/auth/sign-in", {
      method: "POST",
      body: credentials,
    });
    const targetToken = targetSignIn.data.token;

    const restoredRead = await targetApi.request(`/sync/today?today=${DATE}`, { token: targetToken });
    assert.equal(restoredRead.headers.get("X-Sync-Snapshot"), snapshotIdT0);
    assert.equal(restoredRead.data.canonicalRevision, canonicalRevisionT0);
    assert.equal(restoredRead.data.runValues[RUN_ID].casesNeeded, 100);
    assert.equal(restoredRead.data.dayState.runs.length, 1);

    // 5. Synthetic Device A reconnects holding post-backup base T1 and newer offline edits L2.
    const futureStamp = Date.now() + 86_400_000;
    const staleComplete = await targetApi.request(`/sync/today?today=${DATE}`, {
      method: "PUT",
      token: targetToken,
      body: {
        senderId: "device-stale-a",
        payload: {
          syncVersion: 1,
          completeness: "complete",
          baseSnapshotId: snapshotIdT1,
          dayState: {
            date: DATE,
            runs: [
              { id: RUN_ID, brand: "Lucia", flavor: "Cheese", metaUpdatedAt: T1_META + 5_000 },
              { id: OFFLINE_RUN_ID, brand: "Lucia", flavor: "Pep", metaUpdatedAt: T1_META + 5_000 },
            ],
          },
          runValues: {
            [RUN_ID]: { casesNeeded: 150, casesLeft: 150, skidsCompleted: 4, pizzasPerMin: 45 },
            [OFFLINE_RUN_ID]: { casesNeeded: 50, casesLeft: 50, skidsCompleted: 0, pizzasPerMin: 30 },
          },
          runValuesUpdatedAt: {
            [RUN_ID]: futureStamp,
            [OFFLINE_RUN_ID]: futureStamp,
          },
        },
      },
    });
    assert.equal(staleComplete.headers.get("X-Sync-Response"), "partial-fallback");
    assert.equal(staleComplete.headers.get("X-Sync-Convergence"), "fallback");
    assert.equal(staleComplete.data.partialFallback, true);
    assert.equal(staleComplete.data.snapshotId, snapshotIdT0);
    assert.equal(staleComplete.data.canonicalRevision, canonicalRevisionT0);
    assert.equal(staleComplete.data.data.runValues[RUN_ID].casesNeeded, 100);
    assert.equal(staleComplete.data.data.dayState.runs.some((run) => run.id === OFFLINE_RUN_ID), false);

    // 6. A versioned partial delta anchored to post-backup T1 is also rejected without mutating T0.
    const stalePartial = await targetApi.request(`/sync/today?today=${DATE}`, {
      method: "PUT",
      token: targetToken,
      body: {
        senderId: "device-stale-a",
        payload: {
          syncVersion: 1,
          completeness: "partial",
          baseSnapshotId: snapshotIdT1,
          runValues: {
            [RUN_ID]: { casesNeeded: 150, casesLeft: 150, skidsCompleted: 0, pizzasPerMin: 45 },
          },
          runValuesUpdatedAt: { [RUN_ID]: futureStamp },
        },
      },
    });
    assert.equal(stalePartial.headers.get("X-Sync-Response"), "partial-fallback");
    assert.equal(stalePartial.headers.get("X-Sync-Convergence"), "fallback");
    assert.equal(stalePartial.data.partialFallback, true);
    assert.equal(stalePartial.data.snapshotId, snapshotIdT0);
    assert.equal(stalePartial.data.canonicalRevision, canonicalRevisionT0);

    // Confirm directly in PostgreSQL that neither stale write mutated the restored row.
    const persistedAfterStale = await targetOrdinary.query(
      "SELECT canonical_revision::int AS canonical_revision, data FROM daily_sync WHERE date = $1 AND scope = 'live'",
      [DATE],
    );
    assert.equal(persistedAfterStale.rowCount, 1);
    assert.equal(persistedAfterStale.rows[0].canonical_revision, canonicalRevisionT0);
    assert.equal(persistedAfterStale.rows[0].data.runValues[RUN_ID].casesNeeded, 100);
    assert.equal(persistedAfterStale.rows[0].data.dayState.runs.length, 1);

    // 7. Queued operational intents from post-backup state are fenced without mutating T0:
    // a mismatched generation on an existing restored run returns "conflicted", while an
    // intent targeting a post-backup run absent from T0 returns "review-required".
    const staleIntent = await targetApi.request(`/sync/operational-intents?today=${DATE}`, {
      method: "POST",
      token: targetToken,
      body: {
        senderId: "device-stale-a",
        intent: {
          version: 1,
          id: "pitr-stale-start-1",
          date: DATE,
          runId: RUN_ID,
          observedGeneration: `${RUN_ID}:${T1_META}`,
          baseRevision: canonicalRevisionT1,
          resetEpoch: 0,
          effectiveAt: Date.now() - 30_000,
          action: "lifecycle",
          lifecycle: "start",
        },
      },
    });
    assert.equal(staleIntent.data.ok, true);
    assert.equal(staleIntent.data.outcome, "conflicted");
    const restoredRun = staleIntent.data.data.dayState.runs.find((run) => run.id === RUN_ID);
    assert.equal(restoredRun.startedAt, undefined, "stale post-backup intent must not start the restored run");

    const missingRunIntent = await targetApi.request(`/sync/operational-intents?today=${DATE}`, {
      method: "POST",
      token: targetToken,
      body: {
        senderId: "device-stale-a",
        intent: {
          version: 1,
          id: "pitr-missing-run-start-1",
          date: DATE,
          runId: OFFLINE_RUN_ID,
          observedGeneration: `${OFFLINE_RUN_ID}:${T1_META}`,
          baseRevision: canonicalRevisionT1,
          resetEpoch: 0,
          effectiveAt: Date.now() - 25_000,
          action: "lifecycle",
          lifecycle: "start",
        },
      },
    });
    assert.equal(missingRunIntent.data.ok, true);
    assert.equal(missingRunIntent.data.outcome, "review-required");
    assert.equal(
      missingRunIntent.data.data.dayState.runs.some((run) => run.id === OFFLINE_RUN_ID),
      false,
      "post-backup intent for an absent run must not resurrect that run in restored state",
    );

    // 8. Once a device explicitly adopts the restored snapshot ID, deliberate post-recovery writes succeed.
    const adoptedSnapshotId = missingRunIntent.data.snapshotId;
    const postRecoveryWrite = await targetApi.request(`/sync/today?today=${DATE}`, {
      method: "PUT",
      token: targetToken,
      body: {
        senderId: "device-reconciled",
        payload: {
          syncVersion: 1,
          completeness: "complete",
          baseSnapshotId: adoptedSnapshotId,
          dayState: {
            date: DATE,
            runs: [
              { id: RUN_ID, brand: "Lucia", flavor: "Cheese", metaUpdatedAt: T0_META },
            ],
          },
          runValues: {
            [RUN_ID]: { casesNeeded: 110, casesLeft: 110, skidsCompleted: 0, pizzasPerMin: 30 },
          },
          runValuesUpdatedAt: { [RUN_ID]: Date.now() },
        },
      },
    });
    assert.equal(postRecoveryWrite.data.partialFallback, undefined);
    assert.equal(postRecoveryWrite.data.data.runValues[RUN_ID].casesNeeded, 110);
    assert.ok(postRecoveryWrite.data.canonicalRevision > canonicalRevisionT0);
  } finally {
    if (sourceApi) await sourceApi.stop();
    if (targetApi) await targetApi.stop();
    if (targetOrdinary) await targetOrdinary.end();
    if (targetAdmin) await targetAdmin.end();
    await sourceAdmin.end();
  }
}
