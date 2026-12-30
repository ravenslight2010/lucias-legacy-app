// The shared facility PIN grants temporary supervisor permissions.
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { eq, sql } from "drizzle-orm";
import express, { type Express } from "express";
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import pg from "pg";
import cookieParser from "cookie-parser";
import { signLegacyTokenForTests } from "../lib/auth";

type DbModule = typeof import("@workspace/db");
let db: DbModule["db"];
let pool: DbModule["pool"];
let cheeseRecipesTable: DbModule["cheeseRecipesTable"];
let auditLogsTable: DbModule["auditLogsTable"];
let brandProfilesTable: DbModule["brandProfilesTable"];
let dataHealsTable: DbModule["dataHealsTable"];
let usersTable: DbModule["usersTable"];
let userRolesTable: DbModule["userRolesTable"];
let rolesTable: DbModule["rolesTable"];
let seedRoles: () => Promise<void>;
let runDataHeals: () => Promise<void>;
let clearUserValidityCache: () => void;

let adminPool: pg.Pool;
let testDbName: string;
let originalDatabaseUrl: string | undefined;
let server: Server;
let baseUrl: string;

const MANAGER = "manager-1";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

beforeAll(async () => {
  originalDatabaseUrl = process.env.DATABASE_URL;
  if (!originalDatabaseUrl) throw new Error("DATABASE_URL must be set to run integration tests");

  adminPool = new pg.Pool({ connectionString: originalDatabaseUrl });
  adminPool.on("error", () => {});
  testDbName = `helium_pinunlock_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  await adminPool.query(`CREATE DATABASE "${testDbName}"`);

  const testUrl = new URL(originalDatabaseUrl);
  testUrl.pathname = `/${testDbName}`;
  const testUrlStr = testUrl.toString();

  const push = spawnSync("pnpm", ["--filter", "@workspace/db", "run", "push-force"], {
    cwd: repoRoot,
    env: { ...process.env, DATABASE_URL: testUrlStr },
    encoding: "utf8",
  });
  if (push.status !== 0) {
    throw new Error(`drizzle push failed:\n${push.stdout}\n${push.stderr}`);
  }

  process.env.DATABASE_URL = testUrlStr;
  const dbMod = await import("@workspace/db");
  const routerMod = await import("./index");
  const userValidityMod = await import("../lib/userValidity");
  clearUserValidityCache = userValidityMod.clearUserValidityCache;
  db = dbMod.db;
  pool = dbMod.pool;
  cheeseRecipesTable = dbMod.cheeseRecipesTable;
  auditLogsTable = dbMod.auditLogsTable;
  brandProfilesTable = dbMod.brandProfilesTable;
  dataHealsTable = dbMod.dataHealsTable;
  usersTable = dbMod.usersTable;
  userRolesTable = dbMod.userRolesTable;
  rolesTable = dbMod.rolesTable;
  seedRoles = (await import("../lib/roles")).seedRoles;
  runDataHeals = (await import("../lib/dataHeals")).runDataHeals;

  const app: Express = express();
  app.use(express.json({ limit: "10mb" }));
  app.use(cookieParser());
  app.use((req, _res, next) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (req as any).log = { info() {}, warn() {}, error() {}, debug() {} };
    next();
  });
  const observabilityMod = await import("../lib/observability");
  app.use(observabilityMod.observabilityMiddleware);
  app.use("/api", routerMod.default);

  await new Promise<void>((resolve) => {
    server = app.listen(0, () => resolve());
  });
  const addr = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${addr.port}`;
}, 120_000);

afterAll(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (pool) await pool.end();
  if (adminPool) {
    if (testDbName) {
      await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}" WITH (FORCE)`);
    }
    await adminPool.end();
  }
  process.env.DATABASE_URL = originalDatabaseUrl;
}, 120_000);

beforeEach(async () => {
  clearUserValidityCache();
  await db.execute(
    sql`TRUNCATE ${auditLogsTable}, ${userRolesTable}, ${usersTable}, ${rolesTable} RESTART IDENTITY CASCADE`,
  );
  await db.execute(sql`TRUNCATE supervisor_pin_settings`);
  await seedRoles();
  await db.insert(usersTable).values([
    { id: MANAGER, username: "manager", passwordHash: "x" },
    { id: "floor-1", username: "floor", passwordHash: "x" },
    { id: "floor-2", username: "floor2", passwordHash: "x" },
  ]);
  await db.insert(userRolesTable).values([{ userId: MANAGER, role: "manager" }]);
  await call("PUT", "/supervisor-pin", MANAGER, { pin: "4321" });
});

function call(method: string, route: string, userId: string, body?: unknown, cookie?: string) {
  return fetch(`${baseUrl}/api${route}`, {
    method,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${signLegacyTokenForTests(userId)}`,
      ...(cookie ? { cookie } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

async function unlock(userId = "floor-1") {
  const res = await call("POST", "/supervisor-pin/verify", userId, { pin: "4321" });
  expect(res.status).toBe(200);
  const { capabilities } = (await res.json()) as { capabilities: string[] };
  return { capabilities, cookie: res.headers.get("set-cookie")!.split(";")[0] };
}

// A recipe delete needs manage-inventory or edit-production-rules.
const change = (userId: string, cookie?: string) =>
  call("DELETE", "/cheese-recipes", userId, { ids: ["missing"] }, cookie);

describe("supervisor PIN unlock", () => {
  it("grants supervisor permissions to that signed-in user and records it", async () => {
    expect((await change("floor-1")).status).toBe(403);
    const { cookie, capabilities } = await unlock();
    expect(capabilities).toEqual(["review-incidents", "edit-production-rules"]);
    expect((await change("floor-1", cookie)).status).not.toBe(403);
    expect((await change("floor-2", cookie)).status).toBe(403);
    const actions = (await db.select().from(auditLogsTable))
      .filter((row) => row.actor === "floor-1").map((row) => row.action);
    expect(actions).toContain("supervisor_pin_unlock");
    expect(actions).toContain("supervisor_pin_change");
  });

  it("does not grant manager or account permissions", async () => {
    const { cookie } = await unlock();
    expect((await call("PUT", "/supervisor-pin", "floor-1", { pin: "1111" }, cookie)).status).toBe(403);
    expect((await call("GET", "/password-reset-requests", "floor-1", undefined, cookie)).status).toBe(403);
  });

  it("ends when the PIN changes", async () => {
    const { cookie } = await unlock();
    await call("PUT", "/supervisor-pin", MANAGER, { pin: "9999" });
    expect((await change("floor-1", cookie)).status).toBe(403);
    expect((await call("POST", "/supervisor-pin/renew", "floor-1", {}, cookie)).status).toBe(403);
  });

  it("expires if it is not renewed", async () => {
    const { cookie } = await unlock();
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7 * 60_000);
    try {
      expect((await change("floor-1", cookie)).status).toBe(403);
    } finally {
      vi.restoreAllMocks();
    }
  });
});
