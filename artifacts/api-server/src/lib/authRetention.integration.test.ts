import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";

type DbModule = typeof import("@workspace/db");
let db: DbModule["db"];
let pool: DbModule["pool"];
let usersTable: DbModule["usersTable"];
let authSessionsTable: DbModule["authSessionsTable"];
let staffInvitationsTable: DbModule["staffInvitationsTable"];
let runAuthRetention: typeof import("./authRetention")["runAuthRetention"];
let recordSession: typeof import("./authSessions")["recordSession"];
let checkAndTouchSession: typeof import("./authSessions")["checkAndTouchSession"];
let revokeSessionsForUser: typeof import("./authSessions")["revokeSessionsForUser"];
let revokeSession: typeof import("./authSessions")["revokeSession"];
let purgeExpiredSessions: typeof import("./authSessions")["purgeExpiredSessions"];
let sessionIdleTimeoutMs: typeof import("./authSessions")["sessionIdleTimeoutMs"];
let hashSessionToken: typeof import("./authSessions")["hashSessionToken"];
let userHelpers: typeof import("./users");
let sessionRetentionMs: number;
let invitationRetentionMs: number;

let adminPool: pg.Pool;
let testDbName: string;
let originalDatabaseUrl: string | undefined;

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

beforeAll(async () => {
  originalDatabaseUrl = process.env.DATABASE_URL;
  if (!originalDatabaseUrl) throw new Error("DATABASE_URL must be set to run integration tests");

  adminPool = new pg.Pool({ connectionString: originalDatabaseUrl });
  adminPool.on("error", () => {});
  testDbName = `helium_auth_retention_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  await adminPool.query(`CREATE DATABASE "${testDbName}"`);

  const testUrl = new URL(originalDatabaseUrl);
  testUrl.pathname = `/${testDbName}`;
  const testUrlString = testUrl.toString();
  const push = spawnSync("pnpm", ["--filter", "@workspace/db", "run", "push-force"], {
    cwd: repoRoot,
    env: { ...process.env, DATABASE_URL: testUrlString },
    encoding: "utf8",
  });
  if (push.status !== 0) {
    throw new Error(`drizzle push failed:\n${push.stdout}\n${push.stderr}`);
  }

  process.env.DATABASE_URL = testUrlString;
  const dbModule = await import("@workspace/db");
  const authSessionsModule = await import("./authSessions");
  const invitationsModule = await import("./invitations");
  const retentionModule = await import("./authRetention");
  userHelpers = await import("./users");
  db = dbModule.db;
  pool = dbModule.pool;
  usersTable = dbModule.usersTable;
  authSessionsTable = dbModule.authSessionsTable;
  staffInvitationsTable = dbModule.staffInvitationsTable;
  sessionRetentionMs = authSessionsModule.AUTH_SESSION_RETENTION_MS;
  recordSession = authSessionsModule.recordSession;
  checkAndTouchSession = authSessionsModule.checkAndTouchSession;
  revokeSessionsForUser = authSessionsModule.revokeSessionsForUser;
  revokeSession = authSessionsModule.revokeSession;
  purgeExpiredSessions = authSessionsModule.purgeExpiredSessions;
  sessionIdleTimeoutMs = authSessionsModule.sessionIdleTimeoutMs;
  hashSessionToken = authSessionsModule.hashSessionToken;
  invitationRetentionMs = invitationsModule.STAFF_INVITATION_RETENTION_MS;
  runAuthRetention = retentionModule.runAuthRetention;
}, 60_000);

afterAll(async () => {
  if (pool) await pool.end();
  if (adminPool) {
    if (testDbName) await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}" WITH (FORCE)`);
    await adminPool.end();
  }
  process.env.DATABASE_URL = originalDatabaseUrl;
}, 60_000);

describe("auth retention", () => {
  it("removes only rows beyond their grace periods", async () => {
    const now = Date.UTC(2026, 8, 21, 12);
    const userId = "retention-user";
    await db.insert(usersTable).values({
      id: userId,
      username: "retention-user",
      passwordHash: "not-used",
    });

    const sessionIds = {
      oldExpired: randomUUID(),
      recentExpired: randomUUID(),
      active: randomUUID(),
      revokedButUnexpired: randomUUID(),
    };
    const backlogIds = Array.from(
      { length: sessionRetentionMs > 0 ? 1_001 : 0 },
      () => randomUUID(),
    );
    await db.insert(authSessionsTable).values([
      {
        id: sessionIds.oldExpired,
        userId,
        tokenHash: "session-old-expired",
        expiresAt: new Date(now - sessionRetentionMs - 1),
      },
      {
        id: sessionIds.recentExpired,
        userId,
        tokenHash: "session-recent-expired",
        expiresAt: new Date(now - sessionRetentionMs + 1),
      },
      {
        id: sessionIds.active,
        userId,
        tokenHash: "session-active",
        expiresAt: new Date(now + 60_000),
      },
      {
        id: sessionIds.revokedButUnexpired,
        userId,
        tokenHash: "session-revoked-unexpired",
        expiresAt: new Date(now + 60_000),
        revokedAt: new Date(now - sessionRetentionMs - 1),
      },
      ...backlogIds.map((id, index) => ({
        id,
        userId,
        tokenHash: `session-backlog-${index}`,
        expiresAt: new Date(now - sessionRetentionMs - 1),
      })),
    ]);

    const invitationIds = {
      oldExpired: randomUUID(),
      oldConsumed: randomUUID(),
      oldRevoked: randomUUID(),
      recentExpired: randomUUID(),
      usable: randomUUID(),
    };
    const future = new Date(now + 60_000);
    await db.insert(staffInvitationsTable).values([
      {
        id: invitationIds.oldExpired,
        tokenHash: "invite-old-expired",
        invitedBy: userId,
        expiresAt: new Date(now - invitationRetentionMs - 1),
      },
      {
        id: invitationIds.oldConsumed,
        tokenHash: "invite-old-consumed",
        invitedBy: userId,
        expiresAt: future,
        consumedAt: new Date(now - invitationRetentionMs - 1),
      },
      {
        id: invitationIds.oldRevoked,
        tokenHash: "invite-old-revoked",
        invitedBy: userId,
        expiresAt: future,
        revokedAt: new Date(now - invitationRetentionMs - 1),
      },
      {
        id: invitationIds.recentExpired,
        tokenHash: "invite-recent-expired",
        invitedBy: userId,
        expiresAt: new Date(now - invitationRetentionMs + 1),
      },
      {
        id: invitationIds.usable,
        tokenHash: "invite-usable",
        invitedBy: userId,
        expiresAt: future,
      },
    ]);

    await expect(runAuthRetention(now)).resolves.toEqual({
      sessionsDeleted: 1_003,
      invitationsDeleted: 3,
    });

    const sessions = await db.select({ id: authSessionsTable.id }).from(authSessionsTable);
    expect(sessions.map(({ id }) => id).sort()).toEqual([
      sessionIds.active,
      sessionIds.recentExpired,
    ].sort());

    const invitations = await db.select({ id: staffInvitationsTable.id }).from(staffInvitationsTable);
    expect(invitations.map(({ id }) => id).sort()).toEqual([
      invitationIds.recentExpired,
      invitationIds.usable,
    ].sort());
  });

  it("handles missing, revoked, expired, idle, and active sessions", async () => {
    const originalIdleTimeout = process.env.SESSION_IDLE_TIMEOUT_SEC;
    process.env.SESSION_IDLE_TIMEOUT_SEC = "43200";
    try {
      const now = Date.now();
      const userId = randomUUID();
      const tokens = {
        revoked: `revoked-${randomUUID()}`,
        expired: `expired-${randomUUID()}`,
        idle: `idle-${randomUUID()}`,
        active: `active-${randomUUID()}`,
      };
      await db.insert(usersTable).values({
        id: userId,
        username: `session-${userId}`,
        passwordHash: "not-used",
      });
      await db.insert(authSessionsTable).values([
        {
          id: randomUUID(),
          userId,
          tokenHash: hashSessionToken(tokens.revoked),
          expiresAt: new Date(now + 60_000),
          revokedAt: new Date(now - 1),
        },
        {
          id: randomUUID(),
          userId,
          tokenHash: hashSessionToken(tokens.expired),
          expiresAt: new Date(now - 1),
        },
        {
          id: randomUUID(),
          userId,
          tokenHash: hashSessionToken(tokens.idle),
          expiresAt: new Date(now + 60_000),
          lastSeenAt: new Date(now - sessionIdleTimeoutMs() - 1),
        },
        {
          id: randomUUID(),
          userId,
          tokenHash: hashSessionToken(tokens.active),
          expiresAt: new Date(now + 60_000),
          lastSeenAt: new Date(now - 1),
        },
      ]);

      await expect(checkAndTouchSession(userId, "missing-token", now)).resolves.toBe("missing");
      await expect(checkAndTouchSession(userId, tokens.revoked, now)).resolves.toBe("revoked");
      await expect(checkAndTouchSession(userId, tokens.expired, now)).resolves.toBe("expired");
      await expect(checkAndTouchSession(userId, tokens.idle, now)).resolves.toBe("idle");
      await expect(checkAndTouchSession(userId, tokens.active, now)).resolves.toBe("ok");

      const sessions = await db.select().from(authSessionsTable);
      expect(sessions.find(({ tokenHash }) => tokenHash === hashSessionToken(tokens.idle))?.revokedAt)
        .toEqual(new Date(now));
      expect(sessions.find(({ tokenHash }) => tokenHash === hashSessionToken(tokens.active))?.lastSeenAt)
        .toEqual(new Date(now));
    } finally {
      if (originalIdleTimeout === undefined) delete process.env.SESSION_IDLE_TIMEOUT_SEC;
      else process.env.SESSION_IDLE_TIMEOUT_SEC = originalIdleTimeout;
    }
  });

  it("records and revokes sessions, purges expired rows, and clamps idle timeouts", async () => {
    const originalIdleTimeout = process.env.SESSION_IDLE_TIMEOUT_SEC;
    try {
      const userId = randomUUID();
      const username = `session-helper-${userId}`;
      const expiresAt = Date.now() + 60_000;
      const firstToken = `recorded-${randomUUID()}`;
      const secondToken = `revoked-${randomUUID()}`;
      const expiredToken = `expired-${randomUUID()}`;
      await db.insert(usersTable).values({ id: userId, username, passwordHash: "not-used" });

      await recordSession(userId, firstToken, expiresAt);
      await recordSession(userId, secondToken, expiresAt);
      await recordSession(userId, expiredToken, Date.now() - 1);
      let sessions = await db.select().from(authSessionsTable);
      expect(sessions.find(({ tokenHash }) => tokenHash === hashSessionToken(firstToken))?.expiresAt.getTime())
        .toBe(expiresAt);
      expect(hashSessionToken(firstToken)).toMatch(/^[a-f0-9]{64}$/);

      await revokeSession(secondToken);
      await revokeSessionsForUser(userId);
      sessions = await db.select().from(authSessionsTable);
      expect(sessions.filter(({ userId: owner }) => owner === userId).every(({ revokedAt }) => revokedAt !== null))
        .toBe(true);
      const user = await userHelpers.getUserById(userId);
      expect(user?.sessionRevokedAt).toBeInstanceOf(Date);

      await purgeExpiredSessions();
      sessions = await db.select().from(authSessionsTable);
      expect(sessions.some(({ tokenHash }) => tokenHash === hashSessionToken(expiredToken))).toBe(false);

      process.env.SESSION_IDLE_TIMEOUT_SEC = "5.5";
      expect(sessionIdleTimeoutMs()).toBe(5_500);
      process.env.SESSION_IDLE_TIMEOUT_SEC = String(8 * 24 * 60 * 60);
      expect(sessionIdleTimeoutMs()).toBe(7 * 24 * 60 * 60 * 1000);
      process.env.SESSION_IDLE_TIMEOUT_SEC = "invalid";
      expect(sessionIdleTimeoutMs()).toBe(12 * 60 * 60 * 1000);
    } finally {
      if (originalIdleTimeout === undefined) delete process.env.SESSION_IDLE_TIMEOUT_SEC;
      else process.env.SESSION_IDLE_TIMEOUT_SEC = originalIdleTimeout;
    }
  });

  it("normalizes usernames, updates passwords, and handles uniqueness races", async () => {
    const username = `coverage-${randomUUID()}`;
    const created = await userHelpers.createUser(` ${username} `, "initial-password");
    expect(created.ok).toBe(true);
    if (!created.ok) throw new Error("Expected a new user to be created");

    expect(created.user.username).toBe(username);
    await expect(userHelpers.findUserByUsername(` ${username.toUpperCase()} `))
      .resolves.toMatchObject({ id: created.user.id });
    await expect(userHelpers.isUsernameAvailable(username)).resolves.toBe(false);
    await expect(userHelpers.isUsernameAvailable(`${username}-new`)).resolves.toBe(true);
    await expect(userHelpers.getUserById(created.user.id)).resolves.toMatchObject({ id: created.user.id });

    await userHelpers.updateUserPassword(created.user.id, "updated-password");
    const updated = await userHelpers.getUserById(created.user.id);
    expect(updated?.passwordHash).not.toBe(created.user.passwordHash);
    await expect(userHelpers.createUser(username.toUpperCase(), "another-password"))
      .resolves.toEqual({ ok: false, reason: "taken" });

    const uniqueRaceExecutor = {
      select: () => ({ from: () => ({ where: async () => [] }) }),
      insert: () => ({
        values: () => ({
          returning: async () => {
            throw Object.assign(new Error("duplicate key"), { code: "23505" });
          },
        }),
      }),
    } as unknown as Parameters<typeof userHelpers.createUser>[2];
    await expect(userHelpers.createUser(`race-${randomUUID()}`, "password", uniqueRaceExecutor))
      .resolves.toEqual({ ok: false, reason: "taken" });
  });
});
