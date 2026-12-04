import { afterAll, beforeAll, describe, expect, it } from "vitest";
import express, { type Express } from "express";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { monitorEventLoopDelay, performance } from "node:perf_hooks";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { eq } from "drizzle-orm";
import { signLegacyTokenForTests } from "../src/lib/auth";
import { collectDatabaseCapacity } from "../src/lib/databaseCapacity";

type DbModule = typeof import("@workspace/db");
type DataResetRow = DbModule["dataResetTable"]["$inferSelect"];
type ExpressRouter = typeof import("../src/routes/index");

let db: DbModule["db"];
let pool: DbModule["pool"];
let inventoryItemsTable: DbModule["inventoryItemsTable"];
let inventoryLotsTable: DbModule["inventoryLotsTable"];
let inventoryLedgerTable: DbModule["inventoryLedgerTable"];
let inventoryConsumedRunsTable: DbModule["inventoryConsumedRunsTable"];
let dailySyncTable: DbModule["dailySyncTable"];
let dataResetTable: DbModule["dataResetTable"];
let usersTable: DbModule["usersTable"];
let userRolesTable: DbModule["userRolesTable"];
let server: Server;
let baseUrl: string;
let managerHeaders: Record<string, string>;
let itemId: number;
let enqueueServerJob: typeof import("../src/lib/serverJobs")["enqueueServerJob"];
let startServerJobWorkerLoop: typeof import("../src/lib/serverJobs")["startServerJobWorkerLoop"];
let ServerJobWorker: typeof import("../src/lib/serverJobs")["ServerJobWorker"];
let withPoolAcquisitionOperation:
  typeof import("../src/lib/capacityTelemetry")["withPoolAcquisitionOperation"];
let capacityTelemetrySnapshot: typeof import("../src/lib/capacityTelemetry")["capacityTelemetrySnapshot"];
let inFlightRequests = 0;
let peakConcurrentRequests = 0;

const MAX_CLIENTS = 4;
const ROUNDS = 4;
const READINESS_PROBES_PER_ROUND = 4;
const MAX_CONCURRENT_REQUESTS = 32;
// After grouping the day and reset-state reads into one foreground checkout,
// the 30-device wake workload peaked at 22 waiters. Keep one request-ceiling's
// headroom rather than allowing the previous two-checkouts-per-request budget.
const MAX_POOL_WAITERS = MAX_CONCURRENT_REQUESTS;
const MAX_SYNC_WRITE_ATTEMPTS_PER_RUN = MAX_CLIENTS;
const READINESS_INSTANCE_COUNT = 2;
const READINESS_ROUNDS = 2;
const READINESS_PROBES_PER_INSTANCE_PER_ROUND = 6;
const READINESS_PROBE_COUNT =
  READINESS_INSTANCE_COUNT * READINESS_ROUNDS * READINESS_PROBES_PER_INSTANCE_PER_ROUND;
const READINESS_SYNC_WRITE_COUNT = READINESS_INSTANCE_COUNT * READINESS_ROUNDS;
const READINESS_MAX_SYNC_WRITE_ATTEMPTS =
  READINESS_SYNC_WRITE_COUNT * MAX_SYNC_WRITE_ATTEMPTS_PER_RUN;
const READINESS_SYNC_SNAPSHOT_READS = READINESS_ROUNDS;
const READINESS_VERIFY_REQUESTS = 1;
const READINESS_DRAIN_PROBES = READINESS_INSTANCE_COUNT;
const MAX_TOTAL_REQUESTS =
  MAX_CLIENTS * ROUNDS * 2 * MAX_SYNC_WRITE_ATTEMPTS_PER_RUN
  + ROUNDS * 2
  + 3
  + MAX_CLIENTS * ROUNDS * 2
  + MAX_CLIENTS * ROUNDS
  + READINESS_PROBES_PER_ROUND * ROUNDS
  + READINESS_PROBE_COUNT
  + READINESS_MAX_SYNC_WRITE_ATTEMPTS
  + READINESS_SYNC_SNAPSHOT_READS
  + READINESS_VERIFY_REQUESTS
  + READINESS_DRAIN_PROBES;
const REQUEST_TIMEOUT_MS = 10_000;
const RECOVERY_RETRY_BURST = 12;
// Exercise the upper end of the device-reconnect workload in an isolated DB.
const RECOVERY_SLEEPING_DEVICES = 30;
const RECOVERY_ACTIVE_RUNS = 3;
const RECOVERY_IMPORT_PREVIEWS = 4;
const RECOVERY_BACKGROUND_JOBS = 8;
const RECOVERY_BACKLOG_SWEEP_POINTS = [32, 64, 128, 256] as const;
const DATE = "2032-04-09";
const SCHEDULED_DATE = "2032-04-10";
const MANAGER_ID = "api-load-manager";
const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const METRICS_PATH = resolve(repoRoot, "generated-artifacts/api-load-workload/metrics.json");
const API_ENTRY_PATH = resolve(repoRoot, "artifacts/api-server/src/index.ts");
const TSX_PATH = resolve(repoRoot, "scripts/node_modules/.bin/tsx");

const metrics = {
  schemaVersion: 1,
  clients: MAX_CLIENTS,
  rounds: ROUNDS,
  syncWrites: 0,
  syncWriteAttempts: 0,
  syncSnapshotReads: 0,
  syncFallbacks: 0,
  consumeRequests: 0,
  adjustmentRequests: 0,
  verificationRequests: 0,
  healthProbeCount: 0,
  healthProbeElapsedMs: 0,
  healthProbeP95Ms: 0,
  readinessInstances: READINESS_INSTANCE_COUNT,
  readinessProbeCount: 0,
  readinessProbeElapsedMs: 0,
  readinessProbeP95Ms: 0,
  readinessSyncWrites: 0,
  readinessSyncWriteAttempts: 0,
  readinessOptionalReadsPerInstance: 0,
  readinessMaxPoolWaitingCount: 0,
  readinessPoolWaitersAtDrain: 0,
  maxPoolWaitingCount: 0,
  totalRequests: 0,
  peakConcurrentRequests: 0,
  syncElapsedMs: 0,
  inventoryElapsedMs: 0,
  durationMs: 0,
  assertionFailures: 0,
  recoveryScenario: {
    activeRuns: RECOVERY_ACTIVE_RUNS,
    sleepingDevices: RECOVERY_SLEEPING_DEVICES,
    sleepingSnapshots: 0,
    sleepingSnapshotPoolCheckoutsByOperation: {
      auto_track: 0,
      outbox: 0,
      server_job: 0,
      health_check: 0,
      foreground_sync: 0,
      station_activity_evidence: 0,
      unknown: 0,
    },
    sleepingSnapshotCheckoutsPerRequestByOperation: {
      auto_track: 0,
      outbox: 0,
      server_job: 0,
      health_check: 0,
      foreground_sync: 0,
      station_activity_evidence: 0,
      unknown: 0,
    },
    wakeRequests: 0,
    wakePoolCheckoutsByOperation: {
      auto_track: 0,
      outbox: 0,
      server_job: 0,
      health_check: 0,
      foreground_sync: 0,
      station_activity_evidence: 0,
      unknown: 0,
    },
    wakeCheckoutsPerRequestByOperation: {
      auto_track: 0,
      outbox: 0,
      server_job: 0,
      health_check: 0,
      foreground_sync: 0,
      station_activity_evidence: 0,
      unknown: 0,
    },
    validEpochStaleSnapshotPuts: 0,
    validEpochStaleSnapshotPoolCheckoutsByOperation: {
      auto_track: 0,
      outbox: 0,
      server_job: 0,
      health_check: 0,
      foreground_sync: 0,
      station_activity_evidence: 0,
      unknown: 0,
    },
    validEpochStaleSnapshotCheckoutsPerRequestByOperation: {
      auto_track: 0,
      outbox: 0,
      server_job: 0,
      health_check: 0,
      foreground_sync: 0,
      station_activity_evidence: 0,
      unknown: 0,
    },
    wakeLoadComparison: [] as Array<{
      backgroundJobsRunning: boolean;
      wakeRequests: number;
      backgroundJobCheckouts: number;
      foregroundSyncCheckouts: number;
      stationActivityEvidenceCheckouts: number;
      unknownCheckouts: number;
      latencyMs: { count: number; p50: number; p95: number; p99: number; max: number };
      maxPoolWaitingCount: number;
      poolWaitingAtDrain: number;
      activeJobsAtWakeStart: number;
      completedJobsAtWakeEnd: number;
    }>,
    wakeBacklogComparison: [] as Array<{
      jobsRequested: number;
      repetition: number;
      cohortOrder: "worker-stopped-first" | "worker-active-first";
      backgroundJobsRunning: boolean;
      wakeRequests: number;
      backgroundJobCheckouts: number;
      foregroundSyncCheckouts: number;
      foregroundSyncCheckoutsBeyondRequestBaseline: number;
      stationActivityEvidenceCheckouts: number;
      latencyMs: { count: number; p50: number; p95: number; p99: number; max: number };
      maxPoolWaitingCount: number;
      poolWaitingAtWakeEnd: number;
      activeJobsAtWakeStart: number;
      completedJobsBeforeWake: number;
      completedJobsDuringWake: number;
      completedJobsAfterDrain: number;
      unsuccessfulJobsAfterDrain: number;
      queuedJobsAfterWake: number;
      poolWaitingAfterDrain: number;
      poolCheckoutsByOperation: {
        auto_track: number;
        outbox: number;
        server_job: number;
        health_check: number;
        foreground_sync: number;
        station_activity_evidence: number;
        unknown: number;
      };
    }>,
    staleRecoveryRetries: 0,
    importPreviews: 0,
    importApplications: 0,
    backgroundJobsEnqueued: 0,
    backgroundJobsCompleted: 0,
    workerConcurrency: 2,
    peakQueueDepth: 0,
    recoveryBurstMs: 0,
    jobDrainMs: 0,
    requestLatencyMs: { count: 0, p50: 0, p95: 0, p99: 0, max: 0 },
    maxPoolWaitingCount: 0,
    poolWaitingAtDrain: 0,
    eventLoopDelayMs: null as null | { p50: number; p95: number; p99: number; max: number },
    backlogSweep: [] as Array<{
      jobsRequested: number;
      jobsEnqueued: number;
      jobsCompleted: number;
      jobsUnsuccessful: number;
      workerConcurrency: number;
      backlogDepthAtStart: number;
      peakBacklogDepth: number;
      jobDrainMs: number;
      recoveryRequestCount: number;
      requestLatencyMs: { count: number; p50: number; p95: number; p99: number; max: number };
      maxPoolWaitingCount: number;
      poolWaitingAtDrain: number;
      poolWaitingAfterRequests: number;
    }>,
    burstEventLoopDelayMs: null as null | { p50: number; p95: number; p99: number; max: number },
  },
  resetRaceScenario: {
    sleepingSnapshots: 0,
    staleWrites: 0,
    resetEpoch: 0,
    requestCount: 0,
    requestLatencyMs: { count: 0, p50: 0, p95: 0, p99: 0, max: 0 },
    maxPoolWaitingCount: 0,
    poolWaitingAtDrain: 0,
    eventLoopDelayMs: null as null | { p50: number; p95: number; p99: number; max: number },
  },
};

function requireIsolatedApiLoadEnvironment(environment = process.env): string {
  if (
    environment.NODE_ENV !== "test"
    || environment.API_LOAD_TEST_DISPOSABLE_DB !== "1"
    || environment.API_LOAD_TEST_RUNNER !== "1"
    || environment.E2E_TEST_DB !== "1"
    || environment.E2E_APPROVED_DESTRUCTIVE_MODE !== "1"
    || environment.API_LOAD_TEST_POSTGRES_PORT !== new URL(environment.DATABASE_URL ?? "http://invalid").port
    || environment.REPLIT_DEPLOYMENT === "1"
    || /^(production|prod)$/iu.test(environment.APP_ENV ?? "")
  ) {
    throw new Error("API load tests require the isolated disposable test runner.");
  }
  const rawUrl = environment.DATABASE_URL?.trim();
  if (!rawUrl) throw new Error("The isolated API load database URL is missing.");
  let databaseUrl: URL;
  try {
    databaseUrl = new URL(rawUrl);
  } catch {
    throw new Error("The isolated API load database URL is invalid.");
  }
  const databaseName = decodeURIComponent(databaseUrl.pathname.replace(/^\/+/, ""));
  if (
    !["postgres:", "postgresql:"].includes(databaseUrl.protocol)
    || databaseUrl.hostname !== "127.0.0.1"
    || !/^[1-9]\d{0,4}$/u.test(databaseUrl.port)
    || Number(databaseUrl.port) > 65_535
    || databaseUrl.username !== "postgres"
    || databaseUrl.password !== "api-load-ci"
    || databaseUrl.search !== ""
    || databaseUrl.hash !== ""
    || !/^api_load_test_[a-f0-9]{16}$/u.test(databaseName)
  ) {
    throw new Error("API load tests require their named loopback disposable database.");
  }
  if (environment.API_LOAD_TEST_METRICS_PATH !== METRICS_PATH) {
    throw new Error("API load tests require the runner-owned metrics path.");
  }
  return databaseUrl.toString();
}

function authHeaders(): Record<string, string> {
  return { authorization: `Bearer ${signLegacyTokenForTests(MANAGER_ID)}` };
}

function summarizeLatencies(durations: number[]) {
  const sorted = [...durations].sort((a, b) => a - b);
  return {
    count: sorted.length,
    p50: sorted[Math.max(0, Math.ceil(sorted.length * 0.5) - 1)] ?? 0,
    p95: sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0,
    p99: sorted[Math.max(0, Math.ceil(sorted.length * 0.99) - 1)] ?? 0,
    max: sorted.at(-1) ?? 0,
  };
}

async function requestApi(
  path: string,
  options: { method?: string; body?: unknown; manager?: boolean; baseUrl?: string } = {},
): Promise<{ body: unknown; headers: Headers }> {
  inFlightRequests += 1;
  peakConcurrentRequests = Math.max(peakConcurrentRequests, inFlightRequests);
  try {
    const response = await fetch(`${options.baseUrl ?? baseUrl}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.manager ? managerHeaders : authHeaders()),
        ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
      },
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => ({})) as {
        code?: unknown; reasonCode?: unknown;
      };
      const reason = typeof failure.code === "string" ? failure.code
        : typeof failure.reasonCode === "string" ? failure.reasonCode : "no_error_code";
      throw new Error(`API load request failed with HTTP ${response.status} (${reason}).`);
    }
    return { body: await response.json(), headers: response.headers };
  } finally {
    inFlightRequests -= 1;
  }
}

async function requestJson(
  path: string,
  options: { method?: string; body?: unknown; manager?: boolean; baseUrl?: string } = {},
): Promise<unknown> {
  return (await requestApi(path, options)).body;
}

async function probeReadiness(durations: number[], requestBaseUrl = baseUrl): Promise<void> {
  const startedAt = performance.now();
  try {
    const result = await requestJson("/api/readyz", { baseUrl: requestBaseUrl }) as {
      status?: string;
      checks?: { database?: string; auditProtection?: string };
    };
    expect(result.status).toBe("ok");
    expect(result.checks?.database).toBe("ok");
    expect(result.checks?.auditProtection).toBe("ok");
    metrics.healthProbeCount += 1;
  } finally {
    durations.push(Math.max(0, performance.now() - startedAt));
  }
}

function buildRunPayload(
  date: string,
  runId: string,
  client: number,
  round: number,
  baseSnapshotId: string,
) {
  const stamp = Date.now() + client * 100 + round;
  const run = {
    id: runId,
    brand: "Load Fixture",
    flavor: "Cheese",
    metaUpdatedAt: stamp,
  };
  const values = {
    casesNeeded: 10 + round,
    pizzasPerCase: 12,
    casesPerLayer: 0,
    frontlineRecipe: [],
    sauceBarrelLbs: 0,
    sauceOzPerPizza: 0,
    app1OzPerPizza: 0,
    app1BatchLbs: 0,
    app1Type: "",
    app1CheeseRecipe: [],
    app2OzPerPizza: 0,
    app2BatchLbs: 0,
    app2Type: "",
    app2CheeseRecipe: [],
    app3OzPerPizza: 0,
    app3BatchLbs: 0,
    app3Type: "",
    app4OzPerPizza: 0,
    app4BatchLbs: 0,
    app4Type: "",
    app4CheeseRecipe: [],
    pep1OzPerPizza: 0,
    pep1Sticks: 0,
    pep1BatchLbs: 0,
    pep1Type: "",
    pep2OzPerPizza: 0,
    pep2Sticks: 0,
    pep2BatchLbs: 0,
    pep2Type: "",
    crustsPerCycle: 0,
    cycleSpeed: 0,
    speedAdjustment: 0,
    doughRecipe: [{ ingredient: "Flour", lbs: 50 }],
    doughballWeightOz: 8,
    doughBatchYield: 100,
    cartoned: "no",
  };
  return {
    syncVersion: 1,
    completeness: "complete",
    baseSnapshotId,
    dayState: { date, resetAt: 0, runs: [run] },
    runValues: { [runId]: values },
    runValuesUpdatedAt: { [runId]: stamp },
  };
}

function mergeRunOnCanonical(
  canonical: Record<string, any>,
  date: string,
  runId: string,
  client: number,
  round: number,
  baseSnapshotId: string,
): Record<string, any> {
  const incoming = buildRunPayload(date, runId, client, round, baseSnapshotId);
  const incomingRun = incoming.dayState.runs[0];
  return {
    ...canonical,
    syncVersion: 1,
    completeness: "complete",
    baseSnapshotId,
    dayState: {
      ...canonical.dayState,
      date,
      resetAt: canonical.dayState?.resetAt ?? 0,
      runs: [
        ...(canonical.dayState?.runs ?? []).filter((run: { id?: string }) => run.id !== runId),
        incomingRun,
      ],
    },
    runValues: { ...(canonical.runValues ?? {}), ...incoming.runValues },
    runValuesUpdatedAt: {
      ...(canonical.runValuesUpdatedAt ?? {}),
      ...incoming.runValuesUpdatedAt,
    },
  };
}

async function readSyncSnapshot(date: string, requestBaseUrl = baseUrl): Promise<string> {
  const path = date === DATE
    ? `/api/sync/today?today=${DATE}`
    : `/api/sync/${date}?today=${DATE}`;
  metrics.syncSnapshotReads += 1;
  const response = await requestApi(path, {
    manager: date !== DATE,
    baseUrl: requestBaseUrl,
  });
  const snapshotId = response.headers.get("X-Sync-Snapshot");
  if (!snapshotId || !/^[a-f0-9]{64}$/u.test(snapshotId)) {
    throw new Error("API sync snapshot read returned no valid snapshot identity.");
  }
  return snapshotId;
}

async function writeSyncRun(
  date: string,
  runId: string,
  client: number,
  round: number,
  initialSnapshotId: string,
  requestBaseUrl = baseUrl,
): Promise<void> {
  const path = date === DATE
    ? `/api/sync/today?today=${DATE}&epoch=0`
    : `/api/sync/${date}?today=${DATE}&epoch=0`;
  let baseSnapshotId = initialSnapshotId;
  let payload: Record<string, any> = buildRunPayload(date, runId, client, round, baseSnapshotId);
  for (let attempt = 0; attempt < MAX_SYNC_WRITE_ATTEMPTS_PER_RUN; attempt += 1) {
    metrics.syncWriteAttempts += 1;
    const result = await requestJson(path, {
      method: "PUT",
      manager: date !== DATE,
      baseUrl: requestBaseUrl,
      body: { senderId: `api-load-client-${client}`, payload },
    }) as {
      ok?: boolean;
      stale?: boolean;
      partialFallback?: boolean;
      snapshotId?: string;
      data?: {
        dayState?: { runs?: Array<{ id?: string }> };
        runValues?: Record<string, Record<string, number>>;
      };
    };
    expect(result.stale).not.toBe(true);
    if (result.partialFallback) {
      metrics.syncFallbacks += 1;
      if (!result.snapshotId || !/^[a-f0-9]{64}$/u.test(result.snapshotId) || !result.data) {
        throw new Error("API sync fallback omitted its canonical retry snapshot.");
      }
      baseSnapshotId = result.snapshotId;
      payload = mergeRunOnCanonical(
        result.data,
        date,
        runId,
        client,
        round,
        baseSnapshotId,
      );
      continue;
    }
    expect(result.ok).toBe(true);
    expect(result.data?.dayState?.runs?.some((run) => run.id === runId)).toBe(true);
    expect(result.data?.runValues?.[runId]?.casesNeeded).toBe(10 + round);
    metrics.syncWrites += 1;
    return;
  }
  throw new Error("API sync write exceeded its bounded snapshot-retry count.");
}

type ReadinessWorkerMetrics = {
  processId: number;
  databaseChecks: number;
  auditChecks: number;
  backgroundReads: number;
  cacheReads: number;
  poolWaiters: number;
};

type ReadinessApiInstance = {
  child: ChildProcess;
  baseUrl: string;
  logs: string;
  baselineMetrics?: ReadinessWorkerMetrics;
  startError?: string;
};

function readinessWorkerMetrics(headers: Headers): ReadinessWorkerMetrics {
  const readNumber = (name: string): number => {
    const raw = headers.get(name);
    const value = Number(raw);
    if (raw === null || !Number.isInteger(value) || value < 0) {
      throw new Error(`Readiness worker omitted bounded test metric ${name}.`);
    }
    return value;
  };
  return {
    processId: readNumber("x-test-readiness-process"),
    databaseChecks: readNumber("x-test-readiness-database-checks"),
    auditChecks: readNumber("x-test-readiness-audit-checks"),
    backgroundReads: readNumber("x-test-readiness-background-reads"),
    cacheReads: readNumber("x-test-readiness-cache-reads"),
    poolWaiters: readNumber("x-test-readiness-pool-waiters"),
  };
}

async function reserveLoopbackPort(): Promise<number> {
  const reservation = createServer();
  await new Promise<void>((resolve, reject) => {
    reservation.once("error", reject);
    reservation.listen(0, "127.0.0.1", resolve);
  });
  const address = reservation.address() as AddressInfo;
  await new Promise<void>((resolve, reject) => {
    reservation.close((error) => error ? reject(error) : resolve());
  });
  return address.port;
}

function appendBoundedLog(instance: ReadinessApiInstance, chunk: Buffer): void {
  instance.logs = `${instance.logs}${chunk.toString("utf8")}`.slice(-64 * 1024);
}

function startReadinessApiInstance(port: number): ReadinessApiInstance {
  const environment = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (/(?:SECRET|PASSWORD|TOKEN|PRIVATE_KEY|SIGNING_KEYS|CREDENTIAL|API_KEY|PRODUCTION|WEBHOOK|(?:SIGNUP|ACCESS|RECOVERY)_?CODE)|^PROD_|^GIT_URL$/iu.test(key)) {
      delete environment[key];
    }
  }
  for (const key of [
    "REPLIT_DEPLOYMENT",
    "REPLIT_ENVIRONMENT",
    "REPLIT_DEPLOYMENT_ID",
    "REPLIT_DEPLOYMENT_TYPE",
    "LOCAL_AI_BASE_URL",
    "LOCAL_AI_STRICT_READINESS",
    "IMPORT_GOLD_LOCAL_ENABLED",
    "IMPORT_GOLD_LOCAL_BASE_URL",
  ]) {
    delete environment[key];
  }
  const child = spawn(TSX_PATH, [API_ENTRY_PATH], {
    cwd: repoRoot,
    env: {
      ...environment,
      NODE_ENV: "test",
      APP_ENV: "test",
      DATABASE_URL: process.env.DATABASE_URL,
      AUTH_TOKEN_SECRET: "api-load-workload-test-only",
      PORT: String(port),
      E2E_TEST_DB: "1",
      E2E_APPROVED_DESTRUCTIVE_MODE: "1",
      API_LOAD_TEST_DISPOSABLE_DB: "1",
      API_LOAD_TEST_RUNNER: "1",
      API_LOAD_TEST_METRICS_PATH: METRICS_PATH,
      API_LOAD_READINESS_INSTRUMENTATION: "1",
      API_LOAD_READINESS_OPTIONAL_DELAY_MS: "125",
      DISABLE_BACKGROUND_AUXILIARY_SCHEDULERS: "1",
      MASTER_DATA_HEALTH_STARTUP_DELAY_MS: "21600000",
      MASTER_DATA_HEALTH_SCAN_INTERVAL_MS: "21600000",
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  const instance: ReadinessApiInstance = {
    child,
    baseUrl: `http://127.0.0.1:${port}`,
    logs: "",
  };
  child.once("error", () => {
    instance.startError = "Readiness API child could not be started.";
  });
  instance.child.stdout?.on("data", (chunk: Buffer) => appendBoundedLog(instance, chunk));
  instance.child.stderr?.on("data", (chunk: Buffer) => appendBoundedLog(instance, chunk));
  return instance;
}

async function waitForReadinessApiInstance(
  instance: ReadinessApiInstance,
  timeoutMs = 60_000,
): Promise<ReadinessWorkerMetrics> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (instance.startError) throw new Error(instance.startError);
    if (instance.child.exitCode !== null || instance.child.signalCode !== null) {
      throw new Error(`Readiness API child exited before becoming ready: ${instance.logs}`);
    }
    try {
      const response = await fetch(`${instance.baseUrl}/api/readyz`, {
        signal: AbortSignal.timeout(1_000),
      });
      if (response.ok) {
        const body = await response.json() as {
          checks?: { database?: string; auditProtection?: string };
        };
        if (body.checks?.database === "ok" && body.checks.auditProtection === "ok") {
          return readinessWorkerMetrics(response.headers);
        }
      }
    } catch {
      // A newly spawned process may not have bound its port yet.
    }
    await delay(100);
  }
  throw new Error(`Readiness API child did not become ready: ${instance.logs}`);
}

async function waitForChildClose(
  child: ChildProcess,
  timeoutMs: number,
): Promise<{ code: number | null; signal: NodeJS.Signals | null } | null> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return { code: child.exitCode, signal: child.signalCode };
  }
  return new Promise((resolve) => {
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      clearTimeout(timer);
      child.off("close", onClose);
      resolve({ code, signal });
    };
    const onClose = (code: number | null, signal: NodeJS.Signals | null) => finish(code, signal);
    const timer = setTimeout(() => {
      child.off("close", onClose);
      resolve(null);
    }, timeoutMs);
    child.once("close", onClose);
  });
}

async function stopReadinessApiInstances(
  instances: ReadinessApiInstance[],
): Promise<Array<{ code: number | null; signal: NodeJS.Signals | null }>> {
  for (const instance of instances) {
    if (instance.child.exitCode === null && instance.child.signalCode === null) {
      instance.child.kill("SIGTERM");
    }
  }
  const results = await Promise.all(instances.map(({ child }) => waitForChildClose(child, 8_000)));
  const settled: Array<{ code: number | null; signal: NodeJS.Signals | null }> = [];
  for (let index = 0; index < instances.length; index += 1) {
    if (results[index] !== null) {
      settled.push(results[index]!);
      continue;
    }
    const child = instances[index]!.child;
    child.kill("SIGKILL");
    settled.push((await waitForChildClose(child, 2_000)) ?? {
      code: child.exitCode,
      signal: child.signalCode,
    });
  }
  return settled;
}

async function writeMetrics(): Promise<void> {
  metrics.peakConcurrentRequests = peakConcurrentRequests;
  metrics.durationMs = Math.max(0, Date.now() - workloadStartedAt);
  metrics.totalRequests =
    metrics.syncWriteAttempts
    + metrics.syncSnapshotReads
    + metrics.consumeRequests
    + metrics.adjustmentRequests
    + metrics.verificationRequests
    + metrics.healthProbeCount
    + metrics.readinessProbeCount;
  await mkdir(dirname(METRICS_PATH), { recursive: true });
  await writeFile(METRICS_PATH, `${JSON.stringify(metrics, null, 2)}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
}

let workloadStartedAt = Date.now();
let originalDatabaseUrl: string | undefined;

beforeAll(async () => {
  originalDatabaseUrl = process.env.DATABASE_URL;
  const testDatabaseUrl = requireIsolatedApiLoadEnvironment();
  process.env.DATABASE_URL = testDatabaseUrl;

  const dbMod = await import("@workspace/db");
  const routerModule = await import("../src/routes/index") as ExpressRouter;
  const observabilityModule = await import("../src/lib/observability");
  const rolesModule = await import("../src/lib/roles");
  const jobsModule = await import("../src/lib/serverJobs");
  const telemetryModule = await import("../src/lib/capacityTelemetry");
  db = dbMod.db;
  pool = dbMod.pool;
  inventoryItemsTable = dbMod.inventoryItemsTable;
  inventoryLotsTable = dbMod.inventoryLotsTable;
  inventoryLedgerTable = dbMod.inventoryLedgerTable;
  inventoryConsumedRunsTable = dbMod.inventoryConsumedRunsTable;
  dailySyncTable = dbMod.dailySyncTable;
  dataResetTable = dbMod.dataResetTable;
  usersTable = dbMod.usersTable;
  userRolesTable = dbMod.userRolesTable;
  enqueueServerJob = jobsModule.enqueueServerJob;
  startServerJobWorkerLoop = jobsModule.startServerJobWorkerLoop;
  ServerJobWorker = jobsModule.ServerJobWorker;
  withPoolAcquisitionOperation = telemetryModule.withPoolAcquisitionOperation;
  capacityTelemetrySnapshot = telemetryModule.capacityTelemetrySnapshot;
  await rolesModule.seedRoles();
  await db.insert(usersTable).values({
    id: MANAGER_ID,
    username: MANAGER_ID,
    passwordHash: "test-fixture-only",
  });
  await db.insert(userRolesTable).values({ userId: MANAGER_ID, role: "manager" });

  const [item] = await db
    .insert(inventoryItemsTable)
    .values({
      key: "ingredient:Dough:batches",
      category: "ingredient",
      name: "Dough",
      unit: "batches",
    })
    .returning();
  if (!item) throw new Error("API load inventory fixture was not created.");
  itemId = item.id;
  await db.insert(inventoryLotsTable).values({
    itemId,
    qtyReceived: 24,
    qtyRemaining: 24,
    receivedDate: DATE,
  });

  const app: Express = express();
  app.use(observabilityModule.observabilityMiddleware);
  app.use(express.json({ limit: "10mb" }));
  app.use((req, _res, next) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (req as any).log = { info() {}, warn() {}, error() {}, debug() {} };
    next();
  });
  app.use("/api", routerModule.default);
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => resolve());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  managerHeaders = {
    authorization: `Bearer ${signLegacyTokenForTests(MANAGER_ID)}`,
  };
}, 45_000);

afterAll(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (pool) await pool.end();
  process.env.DATABASE_URL = originalDatabaseUrl;
  metrics.peakConcurrentRequests = peakConcurrentRequests;
  metrics.totalRequests =
    metrics.syncWriteAttempts
    + metrics.syncSnapshotReads
    + metrics.consumeRequests
    + metrics.adjustmentRequests
    + metrics.verificationRequests
    + metrics.healthProbeCount
    + metrics.readinessProbeCount;
  metrics.durationMs = Math.max(0, Date.now() - workloadStartedAt);
  await writeMetrics();
});

describe("bounded API application workload against disposable PostgreSQL", () => {
  it("preserves live and scheduled sync data while inventory mutations remain consistent", async () => {
    workloadStartedAt = Date.now();
    const healthProbeDurations: number[] = [];
    const poolWaitSampler = setInterval(() => {
      metrics.maxPoolWaitingCount = Math.max(metrics.maxPoolWaitingCount, pool.waitingCount);
    }, 5);
    try {
      const seededRuns = Array.from({ length: MAX_CLIENTS * ROUNDS }, (_, index) => {
        const client = Math.floor(index / ROUNDS);
        const round = index % ROUNDS;
        const runId = `api-load-live-${client}-${round}`;
        return {
          id: runId,
          brand: "Load Fixture",
          flavor: "Cheese",
          startedAt: Date.now() - 120_000,
          endedAt: Date.now() - 60_000,
          actualCases: 10,
          metaUpdatedAt: Date.now() + client * 100 + round,
        };
      });
      const seededRunValues = Object.fromEntries(seededRuns.map((run, index) => {
        const round = index % ROUNDS;
        return [run.id, { casesNeeded: 10 + round, pizzasPerCase: 12, cartoned: "no" }];
      }));
      await db.insert(dailySyncTable).values({
        scope: "live",
        date: DATE,
        data: {
          dayState: { date: DATE, resetAt: 0, runs: seededRuns },
          runValues: seededRunValues,
          runValuesUpdatedAt: Object.fromEntries(seededRuns.map((run) => [run.id, Date.now()])),
        },
        canonicalRevision: 0,
      }).onConflictDoUpdate({
        target: [dailySyncTable.date, dailySyncTable.scope],
        set: {
          data: {
            dayState: { date: DATE, resetAt: 0, runs: seededRuns },
            runValues: seededRunValues,
            runValuesUpdatedAt: Object.fromEntries(seededRuns.map((run) => [run.id, Date.now()])),
          },
          canonicalRevision: 0,
        },
      });

      const syncStartedAt = Date.now();
      for (let round = 0; round < ROUNDS; round += 1) {
        const [, scheduledSnapshotId] = await Promise.all([
          readSyncSnapshot(DATE),
          readSyncSnapshot(SCHEDULED_DATE),
        ]);
        await Promise.all([
          Promise.all(
            Array.from({ length: MAX_CLIENTS }, (_, client) =>
              writeSyncRun(
                SCHEDULED_DATE,
                `api-load-scheduled-${client}-${round}`,
                client,
                round,
                scheduledSnapshotId,
              ),
            ),
          ),
          Promise.all(
            Array.from({ length: READINESS_PROBES_PER_ROUND }, () =>
              probeReadiness(healthProbeDurations),
            ),
          ),
        ]);
      }
      metrics.syncElapsedMs = Date.now() - syncStartedAt;
      const sortedHealthProbeDurations = [...healthProbeDurations].sort((a, b) => a - b);
      metrics.healthProbeElapsedMs = healthProbeDurations.reduce((sum, duration) => sum + duration, 0);
      metrics.healthProbeP95Ms = Math.ceil(
        sortedHealthProbeDurations.length * 0.95,
      ) > 0
        ? sortedHealthProbeDurations[
          Math.min(sortedHealthProbeDurations.length - 1, Math.ceil(sortedHealthProbeDurations.length * 0.95) - 1)
        ]!
        : 0;

      const [live, scheduled, scheduledList] = await Promise.all([
        requestJson(`/api/sync/today?today=${DATE}`),
        requestJson(`/api/sync/${SCHEDULED_DATE}?today=${DATE}`, { manager: true }),
        requestJson(`/api/sync/scheduled?include=runs&today=${DATE}`, { manager: true }),
      ]) as [
        { dayState?: { runs?: Array<{ id: string }> }; runValues?: Record<string, Record<string, number>> },
        { dayState?: { runs?: Array<{ id: string }> }; runValues?: Record<string, Record<string, number>> } | null,
        Array<{ date: string; runs?: Array<{ id: string; casesNeeded: number }> }>,
      ];
      metrics.verificationRequests = 3;

      const expectedLiveIds = Array.from(
        { length: MAX_CLIENTS * ROUNDS },
        (_, index) => `api-load-live-${Math.floor(index / ROUNDS)}-${index % ROUNDS}`,
      ).sort();
      const expectedScheduledIds = Array.from(
        { length: MAX_CLIENTS * ROUNDS },
        (_, index) => `api-load-scheduled-${Math.floor(index / ROUNDS)}-${index % ROUNDS}`,
      ).sort();
      expect(live.dayState?.runs?.map(({ id }) => id).sort()).toEqual(expectedLiveIds);
      expect(scheduled?.dayState?.runs?.map(({ id }) => id).sort()).toEqual(expectedScheduledIds);
      expect(live.dayState?.runs?.map(({ id }) => id)).not.toContain(expectedScheduledIds[0]);
      expect(scheduled?.dayState?.runs?.map(({ id }) => id)).not.toContain(expectedLiveIds[0]);
      for (let client = 0; client < MAX_CLIENTS; client += 1) {
        for (let round = 0; round < ROUNDS; round += 1) {
          expect(live.runValues?.[`api-load-live-${client}-${round}`]?.casesNeeded).toBe(10 + round);
          expect(scheduled?.runValues?.[`api-load-scheduled-${client}-${round}`]?.casesNeeded).toBe(10 + round);
        }
      }
      expect(scheduledList).toHaveLength(1);
      expect(scheduledList[0]?.date).toBe(SCHEDULED_DATE);
      expect(scheduledList[0]?.runs?.map(({ id }) => id).sort()).toEqual(expectedScheduledIds);
      expect(scheduledList[0]?.runs?.some(({ id }) => expectedLiveIds.includes(id))).toBe(false);

      const inventoryStartedAt = Date.now();
      for (let round = 0; round < ROUNDS; round += 1) {
        await Promise.all(
          Array.from({ length: MAX_CLIENTS }, async (_, client) => {
            const runId = `api-load-live-${client}-${round}`;
            const consume = () => requestJson("/api/inventory/consume", {
              method: "POST",
              body: { runId, lines: [{ itemKey: "ingredient:Dough:batches", qty: 2 }] },
            });
            const [first, retry, adjustment] = await Promise.all([
              consume(),
              consume(),
              requestJson("/api/inventory/adjust", {
                method: "POST",
                manager: true,
                body: { itemId, qtyDelta: -1, note: "bounded API load fixture" },
              }),
            ]) as [
              { applied?: boolean; consumed?: number },
              { applied?: boolean; consumed?: number },
              unknown,
            ];
            expect([first.applied, retry.applied].sort()).toEqual([false, true]);
            expect([first, retry].filter((result) => result.applied)).toHaveLength(1);
            expect([first, retry].filter((result) => result.applied)[0]?.consumed).toBeLessThanOrEqual(1);
            expect(adjustment).toBeTruthy();
            metrics.consumeRequests += 2;
            metrics.adjustmentRequests += 1;
          }),
        );
      }
      metrics.inventoryElapsedMs = Date.now() - inventoryStartedAt;

      const [lots, ledger, consumedRuns] = await Promise.all([
        db.select().from(inventoryLotsTable),
        db.select().from(inventoryLedgerTable),
        db.select().from(inventoryConsumedRunsTable),
      ]);
      const itemLots = lots.filter((lot) => lot.itemId === itemId);
      const itemLedger = ledger.filter((entry) => entry.itemId === itemId);
      const itemClaims = consumedRuns.filter((claim) => claim.runId.startsWith("api-load-live-"));
      const consumeEntries = itemLedger.filter((entry) => entry.type === "consume");
      const adjustmentEntries = itemLedger.filter((entry) => entry.type === "adjust");
      const onHand = itemLots.reduce((sum, lot) => sum + lot.qtyRemaining, 0);
      const ledgerDelta = itemLedger.reduce((sum, entry) => sum + entry.qtyDelta, 0);

      expect(itemLots.every((lot) => lot.qtyRemaining >= 0)).toBe(true);
      expect(onHand).toBeGreaterThanOrEqual(0);
      expect(itemClaims).toHaveLength(MAX_CLIENTS * ROUNDS);
      expect(consumeEntries.length).toBeLessThanOrEqual(MAX_CLIENTS * ROUNDS);
      expect(new Set(consumeEntries.map((entry) => entry.runId)).size).toBe(consumeEntries.length);
      expect(adjustmentEntries).toHaveLength(MAX_CLIENTS * ROUNDS);
      expect(onHand).toBe(24 + ledgerDelta);
      expect(onHand).toBeLessThanOrEqual(24);
      expect(peakConcurrentRequests).toBeGreaterThan(1);
      expect(peakConcurrentRequests).toBeLessThanOrEqual(MAX_CONCURRENT_REQUESTS);
      metrics.totalRequests =
        metrics.syncWriteAttempts
        + metrics.syncSnapshotReads
        + metrics.consumeRequests
        + metrics.adjustmentRequests
        + metrics.verificationRequests
        + metrics.healthProbeCount;
      expect(metrics.syncWrites).toBe(MAX_CLIENTS * ROUNDS);
      expect(metrics.syncWriteAttempts).toBeLessThanOrEqual(
        MAX_CLIENTS * ROUNDS * MAX_SYNC_WRITE_ATTEMPTS_PER_RUN,
      );
      expect(metrics.syncFallbacks).toBe(metrics.syncWriteAttempts - metrics.syncWrites);
      expect(metrics.syncSnapshotReads).toBe(ROUNDS * 2);
      expect(metrics.totalRequests).toBeLessThanOrEqual(MAX_TOTAL_REQUESTS);
    } catch (error) {
      metrics.assertionFailures = 1;
      throw error;
    } finally {
      clearInterval(poolWaitSampler);
      metrics.peakConcurrentRequests = peakConcurrentRequests;
      metrics.totalRequests =
        metrics.syncWriteAttempts
        + metrics.syncSnapshotReads
        + metrics.consumeRequests
        + metrics.adjustmentRequests
        + metrics.verificationRequests
        + metrics.healthProbeCount;
      metrics.durationMs = Math.max(0, Date.now() - workloadStartedAt);
      await writeMetrics();
    }
  }, 180_000);

  it("keeps readiness coalesced per API process while both processes accept sync writes", async () => {
    const instances: ReadinessApiInstance[] = [];
    const readinessDurations: number[] = [];
    const syncWritesAtStart = metrics.syncWrites;
    const syncAttemptsAtStart = metrics.syncWriteAttempts;
    const processIds = new Set<number>();
    let shutdownResults: Array<{ code: number | null; signal: NodeJS.Signals | null }> = [];

    try {
      const ports = await Promise.all(
        Array.from({ length: READINESS_INSTANCE_COUNT }, () => reserveLoopbackPort()),
      );
      instances.push(...ports.map(startReadinessApiInstance));
      const startupMetrics = await Promise.all(
        instances.map((instance) => waitForReadinessApiInstance(instance)),
      );
      for (let index = 0; index < instances.length; index += 1) {
        instances[index]!.baselineMetrics = startupMetrics[index]!;
        processIds.add(startupMetrics[index]!.processId);
      }
      expect(processIds.size).toBe(READINESS_INSTANCE_COUNT);

      const syncStartedAt = Date.now();
      for (let round = 0; round < READINESS_ROUNDS; round += 1) {
        const baseSnapshotId = await readSyncSnapshot(SCHEDULED_DATE, instances[0]!.baseUrl);
        const perInstanceProbeMetrics = instances.map((): ReadinessWorkerMetrics[] => []);
        const probeBatches = instances.map((instance) =>
          Array.from({ length: READINESS_PROBES_PER_INSTANCE_PER_ROUND }, async () => {
            const startedAt = performance.now();
            try {
              const { body, headers } = await requestApi("/api/readyz", {
                baseUrl: instance.baseUrl,
              });
              const result = body as {
                status?: string;
                checks?: { database?: string; auditProtection?: string };
              };
              expect(result.status).toBe("ok");
              expect(result.checks?.database).toBe("ok");
              expect(result.checks?.auditProtection).toBe("ok");
              const observed = readinessWorkerMetrics(headers);
              perInstanceProbeMetrics[instances.indexOf(instance)]!.push(observed);
              metrics.readinessProbeCount += 1;
              return observed;
            } finally {
              readinessDurations.push(Math.max(0, performance.now() - startedAt));
            }
          }),
        );
        await Promise.all([
          ...probeBatches.flat(),
          ...instances.map((instance, index) =>
            writeSyncRun(
              SCHEDULED_DATE,
              `api-readiness-instance-${index}-${round}`,
              index,
              round,
              baseSnapshotId,
              instance.baseUrl,
            ),
          ),
        ]);

        for (let index = 0; index < instances.length; index += 1) {
          const baseline = instances[index]!.baselineMetrics!;
          const observed = perInstanceProbeMetrics[index]!;
          expect(observed).toHaveLength(READINESS_PROBES_PER_INSTANCE_PER_ROUND);
          expect(observed.every((entry) => entry.processId === baseline.processId)).toBe(true);
          expect(Math.max(...observed.map((entry) => entry.databaseChecks))).toBe(
            baseline.databaseChecks +
              (round + 1) * READINESS_PROBES_PER_INSTANCE_PER_ROUND,
          );
          expect(Math.max(...observed.map((entry) => entry.auditChecks))).toBe(
            baseline.auditChecks +
              (round + 1) * READINESS_PROBES_PER_INSTANCE_PER_ROUND,
          );
          expect(Math.max(...observed.map((entry) => entry.backgroundReads))).toBe(
            baseline.backgroundReads + round + 1,
          );
          expect(Math.max(...observed.map((entry) => entry.cacheReads))).toBe(
            baseline.cacheReads + round + 1,
          );
          metrics.readinessMaxPoolWaitingCount = Math.max(
            metrics.readinessMaxPoolWaitingCount,
            ...observed.map((entry) => entry.poolWaiters),
          );
        }
      }
      metrics.syncElapsedMs += Date.now() - syncStartedAt;

      const verification = await requestApi(`/api/sync/${SCHEDULED_DATE}?today=${DATE}`, {
        manager: true,
        baseUrl: instances[0]!.baseUrl,
      });
      metrics.verificationRequests += 1;
      const canonical = verification.body as {
        dayState?: { runs?: Array<{ id: string }> };
        runValues?: Record<string, Record<string, number>>;
      };
      const expectedRunIds = Array.from(
        { length: READINESS_SYNC_WRITE_COUNT },
        (_, index) =>
          `api-readiness-instance-${Math.floor(index / READINESS_ROUNDS)}-${index % READINESS_ROUNDS}`,
      ).sort();
      const actualRunIds = (canonical.dayState?.runs ?? [])
        .map(({ id }) => id)
        .filter((id) => id.startsWith("api-readiness-instance-"));
      expect(actualRunIds.sort()).toEqual(expectedRunIds);
      expect(new Set(actualRunIds).size).toBe(READINESS_SYNC_WRITE_COUNT);
      for (let index = 0; index < READINESS_INSTANCE_COUNT; index += 1) {
        for (let round = 0; round < READINESS_ROUNDS; round += 1) {
          expect(
            canonical.runValues?.[`api-readiness-instance-${index}-${round}`]?.casesNeeded,
          ).toBe(10 + round);
        }
      }

      const drainMetrics = await Promise.all(instances.map(async (instance) => {
        const startedAt = performance.now();
        try {
          const { body, headers } = await requestApi("/api/readyz", {
            baseUrl: instance.baseUrl,
          });
          expect((body as { status?: string }).status).toBe("ok");
          metrics.readinessProbeCount += 1;
          const observed = readinessWorkerMetrics(headers);
          const baseline = instance.baselineMetrics!;
          expect(observed.processId).toBe(baseline.processId);
          expect(observed.databaseChecks).toBe(
            baseline.databaseChecks +
              READINESS_ROUNDS * READINESS_PROBES_PER_INSTANCE_PER_ROUND + 1,
          );
          expect(observed.auditChecks).toBe(
            baseline.auditChecks +
              READINESS_ROUNDS * READINESS_PROBES_PER_INSTANCE_PER_ROUND + 1,
          );
          expect(observed.backgroundReads).toBe(baseline.backgroundReads + READINESS_ROUNDS + 1);
          expect(observed.cacheReads).toBe(baseline.cacheReads + READINESS_ROUNDS + 1);
          return observed;
        } finally {
          readinessDurations.push(Math.max(0, performance.now() - startedAt));
        }
      }));
      metrics.readinessOptionalReadsPerInstance = READINESS_ROUNDS + 1;
      metrics.readinessPoolWaitersAtDrain = Math.max(
        ...drainMetrics.map((entry) => entry.poolWaiters),
      );
      metrics.readinessMaxPoolWaitingCount = Math.max(
        metrics.readinessMaxPoolWaitingCount,
        ...drainMetrics.map((entry) => entry.poolWaiters),
      );
      expect(metrics.readinessPoolWaitersAtDrain).toBe(0);
      expect(metrics.readinessProbeCount).toBe(READINESS_PROBE_COUNT + READINESS_DRAIN_PROBES);
      expect(readinessDurations).toHaveLength(metrics.readinessProbeCount);

      const sortedProbeDurations = [...readinessDurations].sort((left, right) => left - right);
      metrics.readinessProbeElapsedMs = readinessDurations.reduce((sum, value) => sum + value, 0);
      metrics.readinessProbeP95Ms = sortedProbeDurations[
        Math.max(0, Math.ceil(sortedProbeDurations.length * 0.95) - 1)
      ] ?? 0;
      metrics.readinessSyncWrites = metrics.syncWrites - syncWritesAtStart;
      metrics.readinessSyncWriteAttempts = metrics.syncWriteAttempts - syncAttemptsAtStart;
      expect(metrics.readinessSyncWrites).toBe(READINESS_SYNC_WRITE_COUNT);
      expect(metrics.readinessSyncWriteAttempts).toBeGreaterThanOrEqual(READINESS_SYNC_WRITE_COUNT);
      expect(metrics.readinessSyncWriteAttempts).toBeLessThanOrEqual(
        READINESS_MAX_SYNC_WRITE_ATTEMPTS,
      );
      expect(metrics.readinessMaxPoolWaitingCount).toBeLessThanOrEqual(MAX_POOL_WAITERS);
      expect(metrics.readinessProbeP95Ms).toBeLessThan(REQUEST_TIMEOUT_MS);
    } catch (error) {
      metrics.assertionFailures = 1;
      throw error;
    } finally {
      shutdownResults = await stopReadinessApiInstances(instances);
      metrics.totalRequests =
        metrics.syncWriteAttempts
        + metrics.syncSnapshotReads
        + metrics.consumeRequests
        + metrics.adjustmentRequests
        + metrics.verificationRequests
        + metrics.healthProbeCount
        + metrics.readinessProbeCount;
      await writeMetrics();
    }

    expect(shutdownResults).toEqual(
      Array.from({ length: READINESS_INSTANCE_COUNT }, () => ({ code: 0, signal: null })),
    );
  }, 180_000);

  it("attributes a controlled PostgreSQL lock wait without exposing query text", async () => {
    const blocker = await pool.connect();
    const waiter = await pool.connect();
    const lockKey = "3463202610";
    let lockAcquired = false;
    let waitingQuery: Promise<unknown> | undefined;

    try {
      await blocker.query("SELECT pg_advisory_lock($1::bigint)", [lockKey]);
      lockAcquired = true;
      waitingQuery = waiter.query("SELECT pg_advisory_lock($1::bigint)", [lockKey]);
      void waitingQuery.catch(() => undefined);

      const deadline = Date.now() + 2_500;
      let measurement: Awaited<ReturnType<typeof collectDatabaseCapacity>> | undefined;
      while (Date.now() < deadline) {
        measurement = await collectDatabaseCapacity(pool);
        if (
          measurement.status === "observed" &&
          measurement.lockWaitingBackends >= 1 &&
          measurement.activeWaitingBackends >= 1
        ) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 20));
      }

      expect(measurement).toMatchObject({ status: "observed" });
      expect(measurement?.activeWaitingBackends).toBeGreaterThanOrEqual(1);
      expect(measurement?.lockWaitingBackends).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(measurement)).not.toMatch(/pg_advisory_lock|3463202610|queryText|pid/i);
    } finally {
      try {
        if (lockAcquired) {
          await blocker.query("SELECT pg_advisory_unlock($1::bigint)", [lockKey]);
        }
      } finally {
        try {
          if (waitingQuery) await waitingQuery;
        } finally {
          waiter.release();
          blocker.release();
        }
      }
    }

    expect(pool.waitingCount).toBe(0);
  }, 15_000);

  it("preserves separate packaging corrections across runs during a sleeping-device recovery burst", async () => {
    workloadStartedAt = Date.now();
    const recoveryDate = "2032-04-12";
    const recoveryRuns = Array.from({ length: RECOVERY_ACTIVE_RUNS }, (_, index) => ({
      runId: `api-load-recovery-run-${index}`,
      runGeneration: index + 1,
      startingSkids: index * 2 + 1,
      casesOnCurrentSkid: index + 2,
      startingCorrectionGeneration: index * 4 + 3,
    }));
    const initialPackagingByRun = Object.fromEntries(recoveryRuns.map((run) => [run.runId, {
      skidsCompleted: run.startingSkids,
      casesOnCurrentSkid: run.casesOnCurrentSkid,
      correctionGeneration: run.startingCorrectionGeneration,
    }]));
    const expectedPackagingByRun: Record<string, {
      skidsCompleted: number;
      casesOnCurrentSkid: number;
      correctionGeneration: number;
    }> = structuredClone(initialPackagingByRun);
    const assertPackagingState = (payload: Record<string, any>) => {
      const data = payload.data ?? payload;
      for (const run of recoveryRuns) {
        expect(data.runValues[run.runId]).toMatchObject({
          skidsCompleted: expectedPackagingByRun[run.runId]!.skidsCompleted,
          casesOnCurrentSkid: expectedPackagingByRun[run.runId]!.casesOnCurrentSkid,
        });
        expect(data.packagingProgress[run.runId]).toMatchObject(expectedPackagingByRun[run.runId]!);
      }
    };
    const runStartedAt = Date.now() - 60_000;
    const baselineData = {
      dayState: {
        date: recoveryDate,
        runs: recoveryRuns.map((run) => ({
          id: run.runId,
          brand: "Synthetic Recovery Fixture",
          flavor: "Cheese",
          startedAt: runStartedAt,
          metaUpdatedAt: run.runGeneration,
        })),
      },
      runValues: Object.fromEntries(recoveryRuns.map((run) => [run.runId, {
        skidsCompleted: run.startingSkids,
        casesOnCurrentSkid: run.casesOnCurrentSkid,
        traysOnLine: 0,
        batchesReady: 0,
      }])),
      runValuesUpdatedAt: Object.fromEntries(recoveryRuns.map((run) => [run.runId, runStartedAt])),
      packagingProgress: Object.fromEntries(recoveryRuns.map((run) => [run.runId, {
        ...initialPackagingByRun[run.runId],
        updatedAt: runStartedAt,
        manualOverrideUntil: 0,
      }])),
    };
    const requestDurations: number[] = [];
    const recoveryPath = `/api/sync/today?today=${recoveryDate}`;
    const workerIds: string[] = [];
    let workerLoop: ReturnType<typeof startServerJobWorkerLoop> | undefined;
    let eventLoopHistogram: ReturnType<typeof monitorEventLoopDelay> | undefined;
    let priorRecoveryReset: DataResetRow | undefined;
    let recoveryResetOverridden = false;
    const poolWaitSampler = setInterval(() => {
      metrics.recoveryScenario.maxPoolWaitingCount = Math.max(
        metrics.recoveryScenario.maxPoolWaitingCount,
        pool.waitingCount,
      );
    }, 2);

    const timedRequest = async (
      path: string,
      options: { method?: string; body?: unknown; allowConflict?: boolean } = {},
    ) => {
      const startedAt = performance.now();
      inFlightRequests += 1;
      peakConcurrentRequests = Math.max(peakConcurrentRequests, inFlightRequests);
      try {
        const response = await fetch(`${baseUrl}${path}`, {
          method: options.method ?? "GET",
          headers: {
            ...managerHeaders,
            ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await response.json() as Record<string, any>;
        const latencyMs = Math.max(0, performance.now() - startedAt);
        requestDurations.push(latencyMs);
        if (!response.ok && !(options.allowConflict && response.status === 409)) {
          throw new Error(`Recovery workload request failed with HTTP ${response.status}.`);
        }
        return { status: response.status, body, headers: response.headers, latencyMs };
      } finally {
        inFlightRequests -= 1;
      }
    };
    const restoreRecoveryReset = async () => {
      if (!recoveryResetOverridden) return;
      if (priorRecoveryReset) {
        await db.insert(dataResetTable).values(priorRecoveryReset).onConflictDoUpdate({
          target: dataResetTable.scope,
          set: {
            epoch: priorRecoveryReset.epoch,
            resetAt: priorRecoveryReset.resetAt,
          },
        });
      } else {
        await db.delete(dataResetTable).where(eq(dataResetTable.scope, "live"));
      }
      recoveryResetOverridden = false;
    };

    try {
      await db.insert(dailySyncTable).values({
        scope: "live",
        date: recoveryDate,
        data: baselineData,
        canonicalRevision: 1,
      }).onConflictDoUpdate({
        target: [dailySyncTable.date, dailySyncTable.scope],
        set: { data: baselineData, canonicalRevision: 1 },
      });
      const sleepingTelemetryBefore = capacityTelemetrySnapshot();
      const sleepingDevices = await Promise.all(
        Array.from({ length: RECOVERY_SLEEPING_DEVICES }, async (_, index) => {
          const snapshot = await timedRequest(recoveryPath);
          expect(snapshot.status).toBe(200);
          assertPackagingState(snapshot.body);
          const snapshotId = snapshot.headers.get("X-Sync-Snapshot");
          expect(snapshotId).toMatch(/^[a-f0-9]{64}$/u);
          return {
            deviceId: `sleeping-device-${index}`,
            snapshotId: snapshotId!,
            snapshot,
          };
        }),
      );
      const controlWakeDevices = await Promise.all(
        Array.from({ length: RECOVERY_SLEEPING_DEVICES }, async (_, index) => {
          const snapshot = await timedRequest(recoveryPath);
          expect(snapshot.status).toBe(200);
          assertPackagingState(snapshot.body);
          const snapshotId = snapshot.headers.get("X-Sync-Snapshot");
          expect(snapshotId).toMatch(/^[a-f0-9]{64}$/u);
          return {
            deviceId: `control-wake-device-${index}`,
            snapshotId: snapshotId!,
          };
        }),
      );
      const sleepingTelemetryAfter = capacityTelemetrySnapshot();
      metrics.recoveryScenario.sleepingSnapshots = sleepingDevices.length + controlWakeDevices.length;
      const sleepingSnapshotCount = sleepingDevices.length + controlWakeDevices.length;
      for (const operation of [
        "auto_track",
        "outbox",
        "server_job",
        "health_check",
        "foreground_sync",
        "station_activity_evidence",
        "unknown",
      ] as const) {
        const key = `db.pool.acquisition.${operation}.success.count`;
        const acquired = Math.max(
          0,
          (sleepingTelemetryAfter.counters[key] ?? 0) - (sleepingTelemetryBefore.counters[key] ?? 0),
        );
        metrics.recoveryScenario.sleepingSnapshotPoolCheckoutsByOperation[operation] = acquired;
        metrics.recoveryScenario.sleepingSnapshotCheckoutsPerRequestByOperation[operation] =
          sleepingSnapshotCount === 0 ? 0 : Number((acquired / sleepingSnapshotCount).toFixed(3));
      }
      expect(metrics.recoveryScenario.sleepingSnapshotPoolCheckoutsByOperation.unknown).toBe(0);
      const sleepingSnapshot = sleepingDevices[0]!.snapshot;
      let correctionBaseRevision = 1;
      for (const run of recoveryRuns) {
        const expected = expectedPackagingByRun[run.runId]!;
        expected.skidsCompleted += 1;
        expected.correctionGeneration += 1;
        const correction = await timedRequest(`/api/sync/manual-section?today=${recoveryDate}`, {
          method: "POST",
          body: {
            id: `api-load-packaging-correction-${run.runId}`,
            date: recoveryDate,
            runId: run.runId,
            section: "packaging",
            values: { skidsCompleted: expected.skidsCompleted },
            baseValues: {
              skidsCompleted: run.startingSkids,
              casesOnCurrentSkid: run.casesOnCurrentSkid,
            },
            observedGeneration: `${run.runId}:${run.runGeneration}`,
            baseRevision: correctionBaseRevision,
            resetEpoch: 0,
            deviceId: "active-operator-device",
          },
        });
        expect(correction.status).toBe(200);
        correctionBaseRevision = correction.body.canonicalRevision;
        assertPackagingState(correction.body);

        const resumed = await timedRequest(`/api/sync/manual-section?today=${recoveryDate}`, {
          method: "POST",
          body: {
            id: `api-load-packaging-resume-${run.runId}`,
            date: recoveryDate,
            runId: run.runId,
            section: "packaging",
            operation: "resume-packaging",
            correctionGeneration: expected.correctionGeneration,
            values: {
              skidsCompleted: expected.skidsCompleted,
              casesOnCurrentSkid: expected.casesOnCurrentSkid,
            },
            baseValues: {
              skidsCompleted: expected.skidsCompleted,
              casesOnCurrentSkid: expected.casesOnCurrentSkid,
            },
            observedGeneration: `${run.runId}:${run.runGeneration}`,
            baseRevision: correctionBaseRevision,
            resetEpoch: 0,
            deviceId: "active-operator-device",
          },
        });
        expect(resumed.status).toBe(200);
        correctionBaseRevision = resumed.body.canonicalRevision;
        assertPackagingState(resumed.body);
      }

      const queueStart = Date.now();
      const scheduledAt = Date.now();
      for (let index = 0; index < RECOVERY_BACKGROUND_JOBS / 2; index += 1) {
        const scheduledFor = scheduledAt + index * 60_000;
        const scheduled = await enqueueServerJob({
          scope: "live",
          actorId: MANAGER_ID,
          type: "scheduled-evaluation",
          idempotencyKey: `scheduled-evaluation:live:${scheduledFor}`,
          input: { scheduledFor },
        });
        workerIds.push(scheduled.job.id);
        const compaction = await enqueueServerJob({
          scope: "live",
          actorId: MANAGER_ID,
          type: "mutation-compaction",
          idempotencyKey: `api-load-recovery-compaction-${index}`,
          input: {},
        });
        workerIds.push(compaction.job.id);
      }
      metrics.recoveryScenario.backgroundJobsEnqueued = workerIds.length;

      const queueState = async (jobIds: string[] = workerIds) => {
        const result = await pool.query(
          `SELECT
             count(*) FILTER (WHERE status IN ('queued', 'running'))::int AS active,
             count(*) FILTER (WHERE status = 'succeeded')::int AS succeeded,
             count(*) FILTER (WHERE status IN ('failed', 'cancelled'))::int AS unsuccessful
           FROM server_jobs WHERE id = ANY($1::uuid[])`,
          [jobIds],
        );
        return result.rows[0] as { active: number; succeeded: number; unsuccessful: number };
      };
      const runJobsToCompletion = async (workerCount: number, workerIdPrefix: string) => {
        await Promise.all(Array.from({ length: workerCount }, async (_, index) => {
          const worker = new ServerJobWorker(`${workerIdPrefix}-${index}`);
          while (await withPoolAcquisitionOperation("server_job", () => worker.runOnce())) {
            // Keep claiming until the isolated queue has no runnable jobs.
          }
        }));
      };
      metrics.recoveryScenario.peakQueueDepth = (await queueState()).active;
      expect(metrics.recoveryScenario.peakQueueDepth).toBe(RECOVERY_BACKGROUND_JOBS);

      eventLoopHistogram = monitorEventLoopDelay({ resolution: 10 });
      eventLoopHistogram.enable();
      [priorRecoveryReset] = await db.select().from(dataResetTable)
        .where(eq(dataResetTable.scope, "live"));
      await db.insert(dataResetTable).values({
        scope: "live",
        epoch: 1,
        resetAt: new Date(`${recoveryDate}T12:00:00.000Z`),
      }).onConflictDoUpdate({
        target: dataResetTable.scope,
        set: {
          epoch: 1,
          resetAt: new Date(`${recoveryDate}T12:00:00.000Z`),
        },
      });
      recoveryResetOverridden = true;
      const jobDrainStartedAt = performance.now();
      const wakeOperationNames = [
        "auto_track",
        "outbox",
        "server_job",
        "health_check",
        "foreground_sync",
        "station_activity_evidence",
        "unknown",
      ] as const;
      const runWakeComparison = async (
        devices: Array<{ snapshotId: string }>,
        backgroundJobsRunning: boolean,
      ) => {
        const queueAtStart = await queueState();
        const telemetryBefore = capacityTelemetrySnapshot();
        let maxPoolWaitingCount = pool.waitingCount;
        const waitSampler = setInterval(() => {
          maxPoolWaitingCount = Math.max(maxPoolWaitingCount, pool.waitingCount);
        }, 2);
        let wakes: Awaited<ReturnType<typeof timedRequest>>[];
        try {
          wakes = await Promise.all(devices.map((device) =>
            timedRequest(`${recoveryPath}&snapshot=${encodeURIComponent(device.snapshotId)}`),
          ));
        } finally {
          clearInterval(waitSampler);
        }
        for (const wake of wakes) {
          expect(wake.status).toBe(200);
          expect(wake.body).toMatchObject({ resetEpoch: 1, rollover: false });
          assertPackagingState(wake.body);
        }
        const telemetryAfter = capacityTelemetrySnapshot();
        const checkouts = {} as Record<(typeof wakeOperationNames)[number], number>;
        for (const operation of wakeOperationNames) {
          const key = `db.pool.acquisition.${operation}.success.count`;
          checkouts[operation] = Math.max(
            0,
            (telemetryAfter.counters[key] ?? 0) - (telemetryBefore.counters[key] ?? 0),
          );
        }
        const queueAtEnd = await queueState();
        const comparison = {
          backgroundJobsRunning,
          wakeRequests: wakes.length,
          backgroundJobCheckouts: checkouts.server_job,
          foregroundSyncCheckouts: checkouts.foreground_sync,
          stationActivityEvidenceCheckouts: checkouts.station_activity_evidence,
          unknownCheckouts: checkouts.unknown,
          latencyMs: summarizeLatencies(wakes.map((wake) => wake.latencyMs)),
          maxPoolWaitingCount,
          poolWaitingAtDrain: pool.waitingCount,
          activeJobsAtWakeStart: queueAtStart.active,
          completedJobsAtWakeEnd: queueAtEnd.succeeded - queueAtStart.succeeded,
        };
        metrics.recoveryScenario.wakeLoadComparison.push(comparison);
        for (const operation of wakeOperationNames) {
          metrics.recoveryScenario.wakePoolCheckoutsByOperation[operation] += checkouts[operation];
        }
        return wakes;
      };

      const controlWakes = await runWakeComparison(controlWakeDevices, false);
      expect(controlWakes).toHaveLength(RECOVERY_SLEEPING_DEVICES);
      const initialWorkerRun = runJobsToCompletion(
        metrics.recoveryScenario.workerConcurrency,
        "api-load-wake-eight",
      );
      const wakes = await runWakeComparison(sleepingDevices, true);
      await initialWorkerRun;
      expect(wakes).toHaveLength(RECOVERY_SLEEPING_DEVICES);
      metrics.recoveryScenario.wakeRequests = controlWakes.length + wakes.length;
      for (const operation of wakeOperationNames) {
        metrics.recoveryScenario.wakeCheckoutsPerRequestByOperation[operation] =
          Number((metrics.recoveryScenario.wakePoolCheckoutsByOperation[operation]
            / metrics.recoveryScenario.wakeRequests).toFixed(3));
      }
      expect(metrics.recoveryScenario.wakePoolCheckoutsByOperation.foreground_sync)
        .toBe(metrics.recoveryScenario.wakeRequests);
      expect(metrics.recoveryScenario.wakeLoadComparison[0]?.activeJobsAtWakeStart)
        .toBe(RECOVERY_BACKGROUND_JOBS);
      expect(metrics.recoveryScenario.wakeLoadComparison[1]?.activeJobsAtWakeStart)
        .toBeGreaterThan(0);
      expect(metrics.recoveryScenario.wakeLoadComparison[0]?.backgroundJobCheckouts).toBe(0);
      expect(metrics.recoveryScenario.wakeLoadComparison[1]?.backgroundJobCheckouts).toBeGreaterThan(0);
      expect(metrics.recoveryScenario.wakePoolCheckoutsByOperation.unknown).toBe(0);
      expect(metrics.recoveryScenario.wakeLoadComparison.map((run) => run.unknownCheckouts))
        .toEqual([0, 0]);
      expect(metrics.recoveryScenario.wakeLoadComparison.reduce(
        (total, run) => total + run.stationActivityEvidenceCheckouts,
        0,
      )).toBe(metrics.recoveryScenario.wakePoolCheckoutsByOperation.station_activity_evidence);
      expect(metrics.recoveryScenario.wakeLoadComparison.map((run) => run.latencyMs.count))
        .toEqual([RECOVERY_SLEEPING_DEVICES, RECOVERY_SLEEPING_DEVICES]);
      expect(metrics.recoveryScenario.wakeLoadComparison.map((run) => run.foregroundSyncCheckouts))
        .toEqual([RECOVERY_SLEEPING_DEVICES, RECOVERY_SLEEPING_DEVICES]);
      const combinedWakeWaiters = Math.max(
        ...metrics.recoveryScenario.wakeLoadComparison.map((run) => run.maxPoolWaitingCount),
      );
      metrics.recoveryScenario.maxPoolWaitingCount = Math.max(
        metrics.recoveryScenario.maxPoolWaitingCount,
        combinedWakeWaiters,
      );

      const staleSnapshotTelemetryBefore = capacityTelemetrySnapshot();
      const staleSnapshotResponses = await Promise.all(sleepingDevices.map((device) =>
        timedRequest(`${recoveryPath}&epoch=1`, {
          method: "PUT",
          body: {
            senderId: `${device.deviceId}-stale-snapshot`,
            snapshotId: device.snapshotId,
            payload: {
              ...device.snapshot.body,
              syncVersion: 1,
              completeness: "complete",
              baseSnapshotId: device.snapshotId,
            },
          },
        }),
      ));
      const staleSnapshotTelemetryAfter = capacityTelemetrySnapshot();
      metrics.recoveryScenario.validEpochStaleSnapshotPuts = staleSnapshotResponses.length;
      for (const operation of [
        "auto_track",
        "outbox",
        "server_job",
        "health_check",
        "foreground_sync",
        "station_activity_evidence",
        "unknown",
      ] as const) {
        const key = `db.pool.acquisition.${operation}.success.count`;
        const acquired = Math.max(
          0,
          (staleSnapshotTelemetryAfter.counters[key] ?? 0)
            - (staleSnapshotTelemetryBefore.counters[key] ?? 0),
        );
        metrics.recoveryScenario.validEpochStaleSnapshotPoolCheckoutsByOperation[operation] =
          acquired;
        metrics.recoveryScenario.validEpochStaleSnapshotCheckoutsPerRequestByOperation[operation] =
          staleSnapshotResponses.length === 0
            ? 0
            : Number((acquired / staleSnapshotResponses.length).toFixed(3));
      }
      expect(metrics.recoveryScenario.validEpochStaleSnapshotPuts)
        .toBe(RECOVERY_SLEEPING_DEVICES);
      expect(metrics.recoveryScenario.validEpochStaleSnapshotPoolCheckoutsByOperation.foreground_sync)
        .toBe(staleSnapshotResponses.length);
      expect(metrics.recoveryScenario.validEpochStaleSnapshotCheckoutsPerRequestByOperation.foreground_sync)
        .toBe(1);
      expect(metrics.recoveryScenario.validEpochStaleSnapshotPoolCheckoutsByOperation.unknown).toBe(0);
      for (const response of staleSnapshotResponses) {
        expect(response.status).toBe(200);
        expect(response.headers.get("X-Sync-Response")).toBe("partial-fallback");
        expect(response.body).toMatchObject({ ok: true, partialFallback: true });
        assertPackagingState(response.body.data);
      }

      // Rebase each pending device change on the last returned canonical
      // snapshot. The stale burst above must not discard any device intent.
      let rebasedData = staleSnapshotResponses[0]!.body.data as Record<string, any>;
      let rebasedSnapshotId = staleSnapshotResponses[0]!.body.snapshotId as string;
      const rebasedRunIds: string[] = [];
      for (let index = 0; index < sleepingDevices.length; index += 1) {
        const runId = `api-load-rebased-device-run-${index}`;
        rebasedRunIds.push(runId);
        const nextData = structuredClone(rebasedData);
        nextData.dayState.runs.push({
          id: runId,
          brand: "Synthetic Recovery Fixture",
          flavor: "Cheese",
        });
        const rebased = await timedRequest(`${recoveryPath}&epoch=1`, {
          method: "PUT",
          body: {
            senderId: `rebased-device-${index}`,
            snapshotId: rebasedSnapshotId,
            payload: {
              ...nextData,
              syncVersion: 1,
              completeness: "complete",
              baseSnapshotId: rebasedSnapshotId,
            },
          },
        });
        expect(rebased.status).toBe(200);
        expect(rebased.headers.get("X-Sync-Response")).toBe("full");
        expect(rebased.body.partialFallback).not.toBe(true);
        rebasedData = rebased.body.data;
        rebasedSnapshotId = rebased.body.snapshotId;
      }
      expect(rebasedData.dayState.runs.map((run: { id?: string }) => run.id))
        .toEqual(expect.arrayContaining(rebasedRunIds));
      for (const jobsRequested of RECOVERY_BACKLOG_SWEEP_POINTS) {
        const cohortSnapshots = sleepingDevices.map((device) => ({
          snapshotId: device.snapshotId,
        }));
        const repetitionCount = jobsRequested === 256 ? 3 : 1;
        const cohortOrder = (repetition: number) =>
          repetition % 2 === 0 ? "worker-stopped-first" as const : "worker-active-first" as const;
        const enqueueBacklog = async (repetition: number, cohort: "stopped" | "active") => {
          const backlogJobIds: string[] = [];
          const scheduledAt = Date.now();
          for (let index = 0; index < jobsRequested; index += 1) {
            const scheduledFor = scheduledAt + index * 60_000;
            const job = index % 2 === 0
              ? await enqueueServerJob({
                scope: "live",
                actorId: MANAGER_ID,
                type: "scheduled-evaluation",
                idempotencyKey:
                  `api-load-wake-backlog-${jobsRequested}-r${repetition}-${cohort}-scheduled-${scheduledFor}`,
                input: { scheduledFor },
              })
              : await enqueueServerJob({
                scope: "live",
                actorId: MANAGER_ID,
                type: "mutation-compaction",
                idempotencyKey:
                  `api-load-wake-backlog-${jobsRequested}-r${repetition}-${cohort}-compaction-${index}`,
                input: {},
              });
            backlogJobIds.push(job.job.id);
          }
          const initialBacklog = await queueState(backlogJobIds);
          expect(initialBacklog.active + initialBacklog.succeeded).toBe(jobsRequested);
          expect(initialBacklog.unsuccessful).toBe(0);
          return backlogJobIds;
        };

        const runBacklogWakeCohort = async (
          backlogJobIds: string[],
          backgroundJobsRunning: boolean,
          repetition: number,
          order: "worker-stopped-first" | "worker-active-first",
        ) => {
          const queueAtStart = await queueState(backlogJobIds);
          const telemetryBefore = capacityTelemetrySnapshot();
          let maxPoolWaitingCount = pool.waitingCount;
          const waitSampler = setInterval(() => {
            maxPoolWaitingCount = Math.max(maxPoolWaitingCount, pool.waitingCount);
          }, 2);
          let wakes: Awaited<ReturnType<typeof timedRequest>>[];
          try {
            wakes = await Promise.all(cohortSnapshots.map((device) =>
              timedRequest(`${recoveryPath}&snapshot=${encodeURIComponent(device.snapshotId)}`),
            ));
          } finally {
            clearInterval(waitSampler);
          }
          for (const wake of wakes) {
            expect(wake.status).toBe(200);
            expect(wake.body).toMatchObject({ resetEpoch: 1, rollover: false });
            assertPackagingState(wake.body);
          }
          const telemetryAfter = capacityTelemetrySnapshot();
          const poolCheckoutsByOperation = {} as Record<
            (typeof wakeOperationNames)[number],
            number
          >;
          for (const operation of wakeOperationNames) {
            const key = `db.pool.acquisition.${operation}.success.count`;
            poolCheckoutsByOperation[operation] = Math.max(
              0,
              (telemetryAfter.counters[key] ?? 0) - (telemetryBefore.counters[key] ?? 0),
            );
          }
          const queueAtWakeEnd = await queueState(backlogJobIds);
          const result = {
            jobsRequested,
            repetition,
            cohortOrder: order,
            backgroundJobsRunning,
            wakeRequests: wakes.length,
            backgroundJobCheckouts: poolCheckoutsByOperation.server_job,
            foregroundSyncCheckouts: poolCheckoutsByOperation.foreground_sync,
            stationActivityEvidenceCheckouts: poolCheckoutsByOperation.station_activity_evidence,
            foregroundSyncCheckoutsBeyondRequestBaseline: Math.max(
              0,
              poolCheckoutsByOperation.foreground_sync - wakes.length,
            ),
            poolCheckoutsByOperation,
            latencyMs: summarizeLatencies(wakes.map((wake) => wake.latencyMs)),
            maxPoolWaitingCount,
            poolWaitingAtWakeEnd: pool.waitingCount,
            activeJobsAtWakeStart: queueAtStart.active,
            completedJobsBeforeWake: queueAtStart.succeeded,
            completedJobsDuringWake: queueAtWakeEnd.succeeded - queueAtStart.succeeded,
            completedJobsAfterDrain: 0,
            unsuccessfulJobsAfterDrain: 0,
            queuedJobsAfterWake: queueAtWakeEnd.active,
            poolWaitingAfterDrain: 0,
          };
          metrics.recoveryScenario.wakeBacklogComparison.push(result);
          expect(result.wakeRequests).toBe(RECOVERY_SLEEPING_DEVICES);
          // Every wake uses one transaction checkout. A cold station-activity
          // cache can add checkouts when concurrent requests miss before the
          // first evidence read fills the cache; don't treat those as worker
          // checkouts or require an exact total.
          expect(result.foregroundSyncCheckouts).toBeGreaterThanOrEqual(RECOVERY_SLEEPING_DEVICES);
          expect(result.foregroundSyncCheckoutsBeyondRequestBaseline).toBe(
            result.foregroundSyncCheckouts - result.wakeRequests,
          );
          expect(result.poolCheckoutsByOperation.unknown).toBe(0);
          expect(result.activeJobsAtWakeStart + result.completedJobsBeforeWake).toBe(jobsRequested);
          if (backgroundJobsRunning) {
            expect(result.backgroundJobCheckouts).toBeGreaterThan(0);
          } else {
            expect(result.backgroundJobCheckouts).toBe(0);
            expect(result.completedJobsDuringWake).toBe(0);
          }
          return result;
        };

        for (let repetition = 1; repetition <= repetitionCount; repetition += 1) {
          const order = cohortOrder(repetition - 1);
          const cohorts = order === "worker-stopped-first"
            ? ["stopped", "active"] as const
            : ["active", "stopped"] as const;
          const queues: Partial<Record<(typeof cohorts)[number], string[]>> = {};
          const results: Partial<Record<(typeof cohorts)[number], (typeof metrics.recoveryScenario.wakeBacklogComparison)[number]>> = {};

          for (const cohort of cohorts) {
            const backlogJobIds = await enqueueBacklog(repetition, cohort);
            queues[cohort] = backlogJobIds;
            if (cohort === "active") {
              const backlogWorkerRun = runJobsToCompletion(
                metrics.recoveryScenario.workerConcurrency,
                `api-load-wake-backlog-${jobsRequested}-r${repetition}`,
              );
              results[cohort] = await runBacklogWakeCohort(
                backlogJobIds,
                true,
                repetition,
                order,
              );
              await backlogWorkerRun;
            } else {
              results[cohort] = await runBacklogWakeCohort(
                backlogJobIds,
                false,
                repetition,
                order,
              );
            }
          }

          const stopped = results.stopped!;
          const active = results.active!;
          expect(stopped.completedJobsAfterDrain).toBe(0);
          expect(stopped.queuedJobsAfterWake).toBe(jobsRequested);
          const stoppedWorkerRun = runJobsToCompletion(
            metrics.recoveryScenario.workerConcurrency,
            `api-load-wake-backlog-${jobsRequested}-r${repetition}-cleanup`,
          );
          await stoppedWorkerRun;
          const stoppedState = await queueState(queues.stopped!);
          expect(stoppedState.active).toBe(0);
          expect(stoppedState.succeeded).toBe(jobsRequested);
          expect(stoppedState.unsuccessful).toBe(0);
          stopped.completedJobsAfterDrain = stoppedState.succeeded;
          stopped.unsuccessfulJobsAfterDrain = stoppedState.unsuccessful;
          stopped.poolWaitingAfterDrain = pool.waitingCount;

          const activeState = await queueState(queues.active!);
          expect(activeState.active).toBe(0);
          expect(activeState.succeeded).toBe(jobsRequested);
          expect(activeState.unsuccessful).toBe(0);
          active.completedJobsAfterDrain = activeState.succeeded;
          active.unsuccessfulJobsAfterDrain = activeState.unsuccessful;
          active.queuedJobsAfterWake = 0;
          active.poolWaitingAfterDrain = pool.waitingCount;
          expect(active.completedJobsAfterDrain).toBe(jobsRequested);
          expect(active.poolWaitingAfterDrain).toBe(0);
          expect(stopped.poolWaitingAfterDrain).toBe(0);
        }
        expect(metrics.recoveryScenario.wakeBacklogComparison
          .filter((result) => result.jobsRequested === jobsRequested))
          .toHaveLength(repetitionCount * 2);
      }
      await restoreRecoveryReset();

      const importChanges = (index: number) => ({
        mixes: {
          upsert: [{
            id: `api-load-recovery-mix-${index}`,
            name: `Synthetic recovery mix ${index}`,
            brand: "",
            flavor: "",
            batchSize: 1,
            daysEarly: 0,
            notes: "",
            amountAlreadyMade: 0,
            components: [],
            isPrep: false,
            enabled: true,
          }],
        },
      });
      const importBody = (index: number) => ({
        importType: "premix",
        sourceLabel: `Synthetic recovery import ${index}`,
        changes: importChanges(index),
      });
      const importPreview = (index: number) => timedRequest("/api/import-operations/preview", {
        method: "POST",
        body: importBody(index),
      });
      const staleRetries = Array.from({ length: RECOVERY_RETRY_BURST }, (_, index) => {
        const device = sleepingDevices[index % sleepingDevices.length]!;
        const snapshot = device.snapshot;
        return timedRequest(`${recoveryPath}&epoch=0`, {
          method: "PUT",
          body: {
            senderId: `${device.deviceId}-retry-${index}`,
            payload: {
              syncVersion: 1,
              completeness: "complete",
              baseSnapshotId: device.snapshotId,
              dayState: snapshot.body.dayState,
              runValues: snapshot.body.runValues,
              runValuesUpdatedAt: snapshot.body.runValuesUpdatedAt,
            },
          },
        });
      });
      const retryStartedAt = performance.now();
      const retriesAndImports = await Promise.all([
        ...staleRetries,
        ...Array.from({ length: RECOVERY_IMPORT_PREVIEWS }, (_, index) => importPreview(index)),
      ]);
      eventLoopHistogram.disable();
      const nsToMs = (nanoseconds: number) =>
        Math.max(0, Number((nanoseconds / 1_000_000).toFixed(3)));
      metrics.recoveryScenario.burstEventLoopDelayMs = eventLoopHistogram.count > 0
        ? {
          p50: nsToMs(eventLoopHistogram.percentile(50)),
          p95: nsToMs(eventLoopHistogram.percentile(95)),
          p99: nsToMs(eventLoopHistogram.percentile(99)),
          max: nsToMs(eventLoopHistogram.max),
        }
        : { p50: 0, p95: 0, p99: 0, max: 0 };
      metrics.recoveryScenario.recoveryBurstMs = Math.max(0, Math.round(performance.now() - retryStartedAt));
      metrics.recoveryScenario.staleRecoveryRetries = RECOVERY_RETRY_BURST;
      metrics.recoveryScenario.importPreviews = RECOVERY_IMPORT_PREVIEWS;
      for (const response of retriesAndImports.slice(RECOVERY_RETRY_BURST)) {
        expect(response.status).toBe(200);
        expect(response.body.expectedStateHash).toMatch(/^[a-f0-9]{64}$/u);
      }
      const firstImportPreview = retriesAndImports[RECOVERY_RETRY_BURST]!;
      const importApply = await timedRequest("/api/import-operations/api-load-recovery-apply-0001/apply", {
        method: "POST",
        body: {
          ...importBody(0),
          expectedStateHash: firstImportPreview.body.expectedStateHash,
        },
      });
      expect(importApply.status).toBe(200);
      expect(importApply.body.operation).toMatchObject({
        operationId: "api-load-recovery-apply-0001",
        status: "applied",
      });
      metrics.recoveryScenario.importApplications = 1;
      for (const response of retriesAndImports.slice(0, RECOVERY_RETRY_BURST)) {
        expect(response.status).toBe(200);
        expect(response.body.ok).toBe(true);
        assertPackagingState(response.body);
      }

      const finalCanonical = await timedRequest(recoveryPath);
      expect(finalCanonical.status).toBe(200);
      assertPackagingState(finalCanonical.body);

      const deadline = Date.now() + 30_000;
      let state = await queueState();
      while (state.active > 0 && Date.now() < deadline) {
        metrics.recoveryScenario.peakQueueDepth = Math.max(
          metrics.recoveryScenario.peakQueueDepth,
          state.active,
        );
        await new Promise((resolve) => setTimeout(resolve, 50));
        state = await queueState();
      }
      expect(state.active).toBe(0);
      expect(state.succeeded).toBe(RECOVERY_BACKGROUND_JOBS);
      expect(state.unsuccessful).toBe(0);
      metrics.recoveryScenario.backgroundJobsCompleted = state.succeeded;
      metrics.recoveryScenario.jobDrainMs = Math.max(0, Math.round(performance.now() - jobDrainStartedAt));

      await new Promise((resolve) => setTimeout(resolve, 60));
      const telemetry = capacityTelemetrySnapshot();
      const loopDelay = telemetry.distributions["node.event_loop.delay_ms"];
      metrics.recoveryScenario.eventLoopDelayMs = loopDelay
        ? { p50: loopDelay.p50, p95: loopDelay.p95, p99: loopDelay.p99, max: loopDelay.max }
        : null;
      metrics.recoveryScenario.poolWaitingAtDrain = pool.waitingCount;
      expect(metrics.recoveryScenario.poolWaitingAtDrain).toBe(0);

      metrics.recoveryScenario.requestLatencyMs = summarizeLatencies(requestDurations);
      expect(metrics.recoveryScenario.requestLatencyMs.max).toBeLessThan(REQUEST_TIMEOUT_MS);
      expect(peakConcurrentRequests).toBeLessThanOrEqual(MAX_CONCURRENT_REQUESTS);
      expect(metrics.recoveryScenario.maxPoolWaitingCount).toBeLessThanOrEqual(MAX_POOL_WAITERS);
      expect(metrics.recoveryScenario.burstEventLoopDelayMs?.max ?? 0).toBeLessThan(250);

      for (const jobsRequested of RECOVERY_BACKLOG_SWEEP_POINTS) {
        const sweepJobIds: string[] = [];
        const scheduledAt = Date.now();
        for (let index = 0; index < jobsRequested; index += 1) {
          const scheduledFor = scheduledAt + index * 60_000;
          const job = index % 2 === 0
            ? await enqueueServerJob({
              scope: "live",
              actorId: MANAGER_ID,
              type: "scheduled-evaluation",
              idempotencyKey: `api-load-backlog-${jobsRequested}-scheduled-${scheduledFor}`,
              input: { scheduledFor },
            })
            : await enqueueServerJob({
              scope: "live",
              actorId: MANAGER_ID,
              type: "mutation-compaction",
              idempotencyKey: `api-load-backlog-${jobsRequested}-compaction-${index}`,
              input: {},
            });
          sweepJobIds.push(job.job.id);
        }

        const initialState = await queueState(sweepJobIds);
        expect(initialState.active).toBe(jobsRequested);
        const measurement = {
          jobsRequested,
          jobsEnqueued: sweepJobIds.length,
          jobsCompleted: 0,
          jobsUnsuccessful: 0,
          workerConcurrency: metrics.recoveryScenario.workerConcurrency,
          backlogDepthAtStart: initialState.active,
          peakBacklogDepth: initialState.active,
          jobDrainMs: 0,
          recoveryRequestCount: RECOVERY_RETRY_BURST,
          requestLatencyMs: { count: 0, p50: 0, p95: 0, p99: 0, max: 0 },
          maxPoolWaitingCount: pool.waitingCount,
          poolWaitingAtDrain: 0,
          poolWaitingAfterRequests: 0,
        };
        const requestStartIndex = requestDurations.length;
        const drainStartedAt = performance.now();
        const sweepPoolWaitSampler = setInterval(() => {
          measurement.maxPoolWaitingCount = Math.max(
            measurement.maxPoolWaitingCount,
            pool.waitingCount,
          );
        }, 2);
        let sweepState = initialState;
        let sweepResponses: Awaited<ReturnType<typeof timedRequest>>[] = [];
        try {
          workerLoop = startServerJobWorkerLoop({
            concurrency: measurement.workerConcurrency,
            intervalMs: 100,
            pruneIntervalMs: 60_000,
          });

          const recoveryRequests = Promise.all(
            Array.from({ length: RECOVERY_RETRY_BURST }, (_, index) => {
              const device = sleepingDevices[index % sleepingDevices.length]!;
              const snapshot = device.snapshot;
              return timedRequest(`${recoveryPath}&epoch=0`, {
                method: "PUT",
                body: {
                  senderId: `${device.deviceId}-backlog-${jobsRequested}-${index}`,
                  payload: {
                    syncVersion: 1,
                    completeness: "complete",
                    baseSnapshotId: device.snapshotId,
                    dayState: snapshot.body.dayState,
                    runValues: snapshot.body.runValues,
                    runValuesUpdatedAt: snapshot.body.runValuesUpdatedAt,
                  },
                },
              });
            }),
          ).then(
            (responses) => ({ responses }),
            (error: unknown) => ({ error }),
          );
          const sweepDeadline = Date.now() + 60_000;
          while (sweepState.active > 0 && Date.now() < sweepDeadline) {
            measurement.peakBacklogDepth = Math.max(
              measurement.peakBacklogDepth,
              sweepState.active,
            );
            await delay(25);
            sweepState = await queueState(sweepJobIds);
          }
          measurement.poolWaitingAtDrain = pool.waitingCount;
          expect(sweepState.active).toBe(0);
          const requestResult = await recoveryRequests;
          if ("error" in requestResult) throw requestResult.error;
          sweepResponses = requestResult.responses;
        } finally {
          workerLoop?.stop();
          workerLoop = undefined;
          clearInterval(sweepPoolWaitSampler);
        }
        measurement.jobDrainMs = Math.max(0, Math.round(performance.now() - drainStartedAt));
        measurement.jobsCompleted = sweepState.succeeded;
        measurement.jobsUnsuccessful = sweepState.unsuccessful;
        measurement.poolWaitingAfterRequests = pool.waitingCount;
        measurement.maxPoolWaitingCount = Math.max(
          measurement.maxPoolWaitingCount,
          pool.waitingCount,
        );
        measurement.requestLatencyMs = summarizeLatencies(
          requestDurations.slice(requestStartIndex),
        );

        expect(sweepState.succeeded).toBe(jobsRequested);
        expect(sweepState.unsuccessful).toBe(0);
        expect(measurement.jobsEnqueued).toBe(jobsRequested);
        expect(measurement.peakBacklogDepth).toBe(jobsRequested);
        expect(sweepResponses).toHaveLength(RECOVERY_RETRY_BURST);
        for (const response of sweepResponses) {
          expect(response.status).toBe(200);
          expect(response.body.ok).toBe(true);
          assertPackagingState(response.body);
        }
        expect(measurement.requestLatencyMs.max).toBeLessThan(REQUEST_TIMEOUT_MS);
        metrics.recoveryScenario.backlogSweep.push(measurement);
      }
      expect(peakConcurrentRequests).toBeLessThanOrEqual(MAX_CONCURRENT_REQUESTS);
    } catch (error) {
      metrics.assertionFailures = 1;
      throw error;
    } finally {
      workerLoop?.stop();
      eventLoopHistogram?.disable();
      clearInterval(poolWaitSampler);
      await restoreRecoveryReset();
      metrics.peakConcurrentRequests = peakConcurrentRequests;
      metrics.totalRequests += requestDurations.length;
      await writeMetrics();
    }
  }, 180_000);

  it("rejects concurrent pre-reset device snapshots without restoring packaging state", async () => {
    workloadStartedAt = Date.now();
    const runId = "api-load-reset-stale-packaging-run";
    const resetDate = "2032-04-14";
    const resetPath = `/api/sync/today?today=${resetDate}`;
    const stalePayload = {
      syncVersion: 1,
      completeness: "complete",
      dayState: {
        date: resetDate,
        resetAt: 0,
        runs: [{
          id: runId,
          brand: "Synthetic Reset Fixture",
          flavor: "Cheese",
          startedAt: Date.now() - 90_000,
          metaUpdatedAt: 1,
        }],
      },
      runValues: {
        [runId]: { skidsCompleted: 8, casesOnCurrentSkid: 6 },
      },
      runValuesUpdatedAt: { [runId]: Date.now() - 90_000 },
      packagingProgress: {
        [runId]: {
          skidsCompleted: 8,
          casesOnCurrentSkid: 6,
          correctionGeneration: 17,
        },
      },
    };
    const requestDurations: number[] = [];
    let requestCount = 0;
    let eventLoopHistogram: ReturnType<typeof monitorEventLoopDelay> | undefined;
    const poolWaitSampler = setInterval(() => {
      metrics.resetRaceScenario.maxPoolWaitingCount = Math.max(
        metrics.resetRaceScenario.maxPoolWaitingCount,
        pool.waitingCount,
      );
    }, 2);
    const timedRequest = async (
      path: string,
      options: { method?: string; body?: unknown } = {},
    ) => {
      const startedAt = performance.now();
      inFlightRequests += 1;
      peakConcurrentRequests = Math.max(peakConcurrentRequests, inFlightRequests);
      requestCount += 1;
      try {
        const response = await fetch(`${baseUrl}${path}`, {
          method: options.method ?? "GET",
          headers: {
            ...managerHeaders,
            ...(options.body !== undefined ? { "content-type": "application/json" } : {}),
          },
          ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        const body = await response.json() as Record<string, any>;
        requestDurations.push(Math.max(0, performance.now() - startedAt));
        return { status: response.status, body, headers: response.headers };
      } finally {
        inFlightRequests -= 1;
      }
    };

    try {
      const resetState = await timedRequest("/api/sync/reset-epoch");
      expect(resetState.status).toBe(200);
      const initialEpoch = resetState.body.epoch as number;
      expect(Number.isSafeInteger(initialEpoch)).toBe(true);

      await db.insert(dailySyncTable).values({
        scope: "live",
        date: resetDate,
        data: stalePayload,
        canonicalRevision: 1,
      }).onConflictDoUpdate({
        target: [dailySyncTable.date, dailySyncTable.scope],
        set: { data: stalePayload, canonicalRevision: 1 },
      });

      const sleepingDevices = await Promise.all(
        Array.from({ length: RECOVERY_SLEEPING_DEVICES }, async (_, index) => {
          const snapshot = await timedRequest(resetPath);
          expect(snapshot.status).toBe(200);
          expect(snapshot.body.packagingProgress?.[runId]).toMatchObject({
            skidsCompleted: 8,
            casesOnCurrentSkid: 6,
            correctionGeneration: 17,
          });
          const snapshotId = snapshot.headers.get("X-Sync-Snapshot");
          expect(snapshotId).toMatch(/^[a-f0-9]{64}$/u);
          return { deviceId: `pre-reset-device-${index}`, snapshotId: snapshotId! };
        }),
      );
      metrics.resetRaceScenario.sleepingSnapshots = sleepingDevices.length;

      const reset = await timedRequest("/api/sync/reset", { method: "POST" });
      expect(reset.status).toBe(200);
      const resetEpoch = reset.body.epoch as number;
      expect(resetEpoch).toBe(initialEpoch + 1);
      metrics.resetRaceScenario.resetEpoch = resetEpoch;

      eventLoopHistogram = monitorEventLoopDelay({ resolution: 10 });
      eventLoopHistogram.enable();
      const staleResponses = await Promise.all(sleepingDevices.map((device) =>
        timedRequest(`${resetPath}&epoch=${initialEpoch}`, {
          method: "PUT",
          body: {
            senderId: device.deviceId,
            payload: {
              ...stalePayload,
              baseSnapshotId: device.snapshotId,
            },
          },
        }),
      ));
      eventLoopHistogram.disable();
      const nsToMs = (nanoseconds: number) =>
        Math.max(0, Number((nanoseconds / 1_000_000).toFixed(3)));
      metrics.resetRaceScenario.eventLoopDelayMs = eventLoopHistogram.count > 0
        ? {
          p50: nsToMs(eventLoopHistogram.percentile(50)),
          p95: nsToMs(eventLoopHistogram.percentile(95)),
          p99: nsToMs(eventLoopHistogram.percentile(99)),
          max: nsToMs(eventLoopHistogram.max),
        }
        : { p50: 0, p95: 0, p99: 0, max: 0 };
      metrics.resetRaceScenario.staleWrites = staleResponses.length;
      for (const response of staleResponses) {
        expect(response.status).toBe(200);
        expect(response.headers.get("X-Sync-Response")).toBe("stale");
        expect(response.body).toMatchObject({ ok: true, stale: true, epoch: resetEpoch });
        expect(response.body).not.toHaveProperty("data");
        expect(response.body).not.toHaveProperty("packagingProgress");
      }

      const epochlessResponses = await Promise.all([
        timedRequest(resetPath, {
          method: "PUT",
          body: { senderId: "missing-epoch-device", payload: stalePayload },
        }),
        timedRequest(`${resetPath}&epoch=not-an-epoch`, {
          method: "PUT",
          body: { senderId: "malformed-epoch-device", payload: stalePayload },
        }),
      ]);
      metrics.resetRaceScenario.staleWrites += epochlessResponses.length;
      for (const response of epochlessResponses) {
        expect(response.status).toBe(200);
        expect(response.headers.get("X-Sync-Response")).toBe("stale");
        expect(response.body).toMatchObject({ ok: true, stale: true, epoch: resetEpoch });
        expect(response.body).not.toHaveProperty("data");
        expect(response.body).not.toHaveProperty("packagingProgress");
      }

      const canonical = await timedRequest(resetPath);
      expect(canonical.status).toBe(200);
      expect(canonical.body.resetEpoch).toBe(resetEpoch);
      expect(canonical.body.dayState?.runs).toEqual([]);
      expect(canonical.body.runValues).toEqual({});
      expect(canonical.body.packagingProgress ?? {}).toEqual({});

      metrics.resetRaceScenario.poolWaitingAtDrain = pool.waitingCount;
      expect(metrics.resetRaceScenario.poolWaitingAtDrain).toBe(0);
      expect(metrics.resetRaceScenario.maxPoolWaitingCount).toBeLessThanOrEqual(MAX_POOL_WAITERS);
      const sortedLatencies = [...requestDurations].sort((a, b) => a - b);
      metrics.resetRaceScenario.requestCount = requestCount;
      metrics.resetRaceScenario.requestLatencyMs = {
        count: sortedLatencies.length,
        p50: sortedLatencies[Math.max(0, Math.ceil(sortedLatencies.length * 0.5) - 1)] ?? 0,
        p95: sortedLatencies[Math.max(0, Math.ceil(sortedLatencies.length * 0.95) - 1)] ?? 0,
        p99: sortedLatencies[Math.max(0, Math.ceil(sortedLatencies.length * 0.99) - 1)] ?? 0,
        max: sortedLatencies.at(-1) ?? 0,
      };
      expect(metrics.resetRaceScenario.requestLatencyMs.max).toBeLessThan(REQUEST_TIMEOUT_MS);
    } catch (error) {
      metrics.assertionFailures = 1;
      throw error;
    } finally {
      eventLoopHistogram?.disable();
      clearInterval(poolWaitSampler);
      metrics.resetRaceScenario.poolWaitingAtDrain = pool.waitingCount;
      metrics.resetRaceScenario.requestCount = requestCount;
      await writeMetrics();
    }
  }, 60_000);
});
