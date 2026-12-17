import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  checkOffsiteHealth,
  createGitHubReleasesBackend,
  createS3Backend,
  evaluateBackupHealth,
  formatBackupTimestamp,
  parseBackupTimestamp,
  parseOffsiteCliArgs,
  planRetention,
  runScheduledBackup,
  sanitizeOperatorText,
  sendBackupAlert,
  signAwsV4Request,
  validateRemoteHttpsUrl,
} from "./postgres-backup-offsite.mjs";

const TEST_PASSPHRASE = "test-only-encryption-passphrase-32chars";
const TEST_ACCESS_KEY_ID = "CI-ACCESS-KEY-0001";
const TEST_S3_SECRET_ACCESS_KEY = [
  "wJalrXUtnFEMI/",
  "K7MDENG/bPxRfiCYEXAMPLEKEY",
].join("");
const TEST_DATABASE_PASSWORD = ["UltraSecretDbPass", "9876"].join("");
const TEST_S3_SECRET = ["SuperSecretS3Key", "1234567890"].join("");

async function startMockServer(handler) {
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    await handler(req, res, body);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test("parseOffsiteCliArgs parses valid commands and rejects secret flags", () => {
  assert.deepEqual(parseOffsiteCliArgs(["run", "--dry-run-prune"]), {
    command: "run",
    flags: { dryRunPrune: true },
  });
  assert.deepEqual(parseOffsiteCliArgs(["prune", "--dry-run"]), {
    command: "prune",
    flags: { dryRun: true },
  });
  assert.deepEqual(parseOffsiteCliArgs(["check-health"]), {
    command: "check-health",
    flags: {},
  });
  assert.throws(
    () => parseOffsiteCliArgs(["run", "--passphrase", "secret"]),
    /Do not pass secrets on the command line/,
  );
  assert.throws(
    () => parseOffsiteCliArgs(["run", "--token=ghp_123456"]),
    /Do not pass secrets on the command line/,
  );
  assert.throws(
    () => parseOffsiteCliArgs(["unknown"]),
    /Unknown command/,
  );
});

test("validateRemoteHttpsUrl enforces HTTPS for non-loopback endpoints and forbids embedded credentials", () => {
  assert.equal(validateRemoteHttpsUrl("https://r2.example.com", "ENDPOINT").hostname, "r2.example.com");
  assert.equal(validateRemoteHttpsUrl("http://127.0.0.1:9000", "ENDPOINT").port, "9000");
  assert.throws(() => validateRemoteHttpsUrl("http://r2.example.com", "ENDPOINT"), /must use https:\/\//);
  assert.throws(() => validateRemoteHttpsUrl("https://user:pass@r2.example.com", "ENDPOINT"), /must not embed credentials/);
});

test("formatBackupTimestamp and parseBackupTimestamp round-trip UTC timestamps", () => {
  const date = new Date("2026-12-11T03:05:09.000Z");
  const stamp = formatBackupTimestamp(date);
  assert.equal(stamp, "2026-12-11T030509Z");
  assert.equal(parseBackupTimestamp(`lucia-${stamp}.pgdump.enc`)?.toISOString(), date.toISOString());
  assert.equal(parseBackupTimestamp("no-timestamp.enc"), null);
});

test("planRetention applies GFS daily/weekly/monthly retention and always keeps the newest backup", () => {
  const backups = [];
  // Generate 45 daily backups spanning >1 month.
  const base = Date.UTC(2026, 11, 11, 3, 0, 0);
  for (let i = 0; i < 45; i += 1) {
    const dt = new Date(base - i * 86_400_000);
    backups.push({
      id: `backup-${i}`,
      createdAt: dt.toISOString(),
      encryptedBytes: 10_000,
    });
  }
  // Add a second older backup on the same day as backup-0 (should be pruned).
  backups.push({
    id: "backup-0-earlier-same-day",
    createdAt: new Date(base - 3_600_000).toISOString(),
    encryptedBytes: 10_000,
  });

  const plan = planRetention(backups, { daily: 3, weekly: 2, monthly: 2 });
  const keptIds = new Set(plan.keep.map((b) => b.id));
  const prunedIds = new Set(plan.prune.map((b) => b.id));

  assert.equal(keptIds.has("backup-0"), true, "newest backup is always kept");
  assert.equal(keptIds.has("backup-1"), true, "second daily backup kept");
  assert.equal(keptIds.has("backup-2"), true, "third daily backup kept");
  assert.equal(prunedIds.has("backup-0-earlier-same-day"), true, "duplicate same-day older backup pruned");
  assert.ok(plan.prune.length > 30, "expired backups beyond GFS buckets are pruned");
  assert.equal(plan.keep.length + plan.prune.length, backups.length);
});

test("evaluateBackupHealth detects missing backups, stale runs, floor violations, and unexpected size drops", () => {
  const now = new Date("2026-12-11T05:00:00.000Z");

  const empty = evaluateBackupHealth([], { now });
  assert.equal(empty.healthy, false);
  assert.equal(empty.issues[0].code, "missing_backups");

  const healthy = evaluateBackupHealth([
    { id: "b1", createdAt: "2026-12-11T03:00:00.000Z", encryptedBytes: 10_000 },
    { id: "b2", createdAt: "2026-12-10T03:00:00.000Z", encryptedBytes: 10_200 },
    { id: "b3", createdAt: "2026-12-09T03:00:00.000Z", encryptedBytes: 9_800 },
  ], { now });
  assert.equal(healthy.healthy, true);
  assert.equal(healthy.ageHours, 2);
  assert.equal(healthy.baselineMedianBytes, 10_000);

  const stale = evaluateBackupHealth([
    { id: "b1", createdAt: "2026-12-09T03:00:00.000Z", encryptedBytes: 10_000 },
  ], { now, maxAgeHours: 26 });
  assert.equal(stale.healthy, false);
  assert.equal(stale.issues.some((i) => i.code === "stale_backup"), true);

  const sizeDrop = evaluateBackupHealth([
    { id: "b1", createdAt: "2026-12-11T03:00:00.000Z", encryptedBytes: 4_000 },
    { id: "b2", createdAt: "2026-12-10T03:00:00.000Z", encryptedBytes: 10_000 },
    { id: "b3", createdAt: "2026-12-09T03:00:00.000Z", encryptedBytes: 10_400 },
  ], { now, minSizeRatio: 0.7 });
  assert.equal(sizeDrop.healthy, false);
  assert.equal(sizeDrop.issues.some((i) => i.code === "unexpected_size_drop"), true);
});

test("signAwsV4Request produces standard AWS4-HMAC-SHA256 headers", () => {
  const headers = signAwsV4Request({
    method: "PUT",
    url: "https://account.r2.cloudflarestorage.com/my-bucket/prefix/file.enc",
    region: "auto",
    accessKeyId: TEST_ACCESS_KEY_ID,
    secretAccessKey: TEST_S3_SECRET_ACCESS_KEY,
    now: new Date("2026-12-11T03:00:00.000Z"),
  });
  assert.match(
    headers.authorization,
    new RegExp(
      `^AWS4-HMAC-SHA256 Credential=${TEST_ACCESS_KEY_ID}/20261211/auto/s3/aws4_request, SignedHeaders=host;x-amz-content-sha256;x-amz-date, Signature=[a-f0-9]{64}$`,
    ),
  );
  assert.equal(headers["x-amz-date"], "20261211T030000Z");
});

test("S3-compatible backend uploads, verifies size, lists, and deletes backups with SigV4", async () => {
  const store = new Map();
  const seenAuthHeaders = [];
  const server = await startMockServer((req, res, body) => {
    seenAuthHeaders.push(req.headers.authorization ?? "");
    const url = new URL(req.url, "http://127.0.0.1");
    const match = url.pathname.match(/^\/([^/]+)(?:\/(.*))?$/u);
    const key = match?.[2] ? decodeURIComponent(match[2]) : "";

    if (req.method === "PUT" && key) {
      store.set(key, { bytes: body, lastModified: new Date().toISOString() });
      res.writeHead(200);
      res.end();
      return;
    }
    if (req.method === "HEAD" && key) {
      const obj = store.get(key);
      if (!obj) {
        res.writeHead(404);
        res.end();
        return;
      }
      res.writeHead(200, { "content-length": String(obj.bytes.length) });
      res.end();
      return;
    }
    if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") ?? "";
      const items = [...store.entries()]
        .filter(([k]) => k.startsWith(prefix))
        .map(([k, v]) => `<Contents><Key>${k}</Key><Size>${v.bytes.length}</Size><LastModified>${v.lastModified}</LastModified></Contents>`)
        .join("");
      res.writeHead(200, { "content-type": "application/xml" });
      res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${items}</ListBucketResult>`);
      return;
    }
    if (req.method === "DELETE" && key) {
      store.delete(key);
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(400);
    res.end();
  });

  const dir = await mkdtemp(path.join(tmpdir(), "pg-offsite-s3-"));
  try {
    const fileName = "lucia-2026-12-11T030000Z.pgdump.enc";
    const archivePath = path.join(dir, fileName);
    const metadataPath = `${archivePath}.meta.json`;
    await writeFile(archivePath, Buffer.alloc(512, 0xab));
    await writeFile(metadataPath, JSON.stringify({ format: "LPGBK001", encryptedBytes: 512 }));

    const backend = createS3Backend({
      BACKUP_S3_ENDPOINT: server.baseUrl,
      BACKUP_S3_BUCKET: "lucia-offsite-backups",
      BACKUP_S3_REGION: "auto",
      BACKUP_S3_PREFIX: "prod/",
      BACKUP_S3_ACCESS_KEY_ID: "test-access-key",
      BACKUP_S3_SECRET_ACCESS_KEY: "test-secret-key",
    });

    const uploaded = await backend.uploadBackup({ archivePath, metadataPath, fileName });
    assert.equal(uploaded.encryptedBytes, 512);
    assert.equal(uploaded.verifiedRemoteBytes, 512);
    assert.equal(store.has(`prod/${fileName}`), true);
    assert.equal(store.has(`prod/${fileName}.meta.json`), true);
    assert.ok(seenAuthHeaders.every((h) => h.startsWith("AWS4-HMAC-SHA256 ")));

    const listed = await backend.listBackups();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].fileName, fileName);
    assert.equal(listed[0].encryptedBytes, 512);

    await backend.deleteBackup(listed[0]);
    assert.equal(store.size, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await server.close();
  }
});

test("GitHub Releases backend refuses app repo and public repos, and uploads/lists/deletes in private repo", async () => {
  assert.throws(
    () => createGitHubReleasesBackend({
      BACKUP_GITHUB_REPO: "acme/lucia-app",
      GITHUB_REPOSITORY: "acme/lucia-app",
      BACKUP_GITHUB_TOKEN: "ghp_testtoken1234567890",
    }),
    /separate private GitHub repository/,
  );

  let isPrivate = false;
  const releases = new Map();
  let nextReleaseId = 100;
  let serverBaseUrl = "";

  const server = await startMockServer((req, res, body) => {
    const url = new URL(req.url, serverBaseUrl);
    if (req.method === "GET" && url.pathname === "/repos/acme/lucia-backups") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ full_name: "acme/lucia-backups", private: isPrivate }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/repos/acme/lucia-backups/releases") {
      const payload = JSON.parse(body.toString("utf8"));
      const id = nextReleaseId++;
      const release = {
        id,
        tag_name: payload.tag_name,
        created_at: "2026-12-11T03:00:00Z",
        upload_url: `${serverBaseUrl}/uploads/releases/${id}/assets{?name,label}`,
        assets: [],
      };
      releases.set(id, release);
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify(release));
      return;
    }
    const uploadMatch = url.pathname.match(/^\/uploads\/releases\/(\d+)\/assets$/u);
    if (req.method === "POST" && uploadMatch) {
      const release = releases.get(Number(uploadMatch[1]));
      const asset = {
        id: release.assets.length + 1,
        name: url.searchParams.get("name"),
        size: body.length,
      };
      release.assets.push(asset);
      res.writeHead(201, { "content-type": "application/json" });
      res.end(JSON.stringify(asset));
      return;
    }
    if (req.method === "GET" && url.pathname === "/repos/acme/lucia-backups/releases") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify([...releases.values()]));
      return;
    }
    const delReleaseMatch = url.pathname.match(/^\/repos\/acme\/lucia-backups\/releases\/(\d+)$/u);
    if (req.method === "DELETE" && delReleaseMatch) {
      releases.delete(Number(delReleaseMatch[1]));
      res.writeHead(204);
      res.end();
      return;
    }
    if (req.method === "DELETE" && url.pathname.startsWith("/repos/acme/lucia-backups/git/refs/tags/")) {
      res.writeHead(204);
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });
  serverBaseUrl = server.baseUrl;

  const dir = await mkdtemp(path.join(tmpdir(), "pg-offsite-gh-"));
  try {
    const fileName = "lucia-2026-12-11T030000Z.pgdump.enc";
    const archivePath = path.join(dir, fileName);
    const metadataPath = `${archivePath}.meta.json`;
    await writeFile(archivePath, Buffer.alloc(400, 0xcd));
    await writeFile(metadataPath, JSON.stringify({ format: "LPGBK001", encryptedBytes: 400 }));

    const backend = createGitHubReleasesBackend({
      BACKUP_GITHUB_REPO: "acme/lucia-backups",
      GITHUB_REPOSITORY: "acme/lucia-app",
      BACKUP_GITHUB_TOKEN: "ghp_testtoken1234567890",
      BACKUP_GITHUB_API_URL: server.baseUrl,
    });

    // Must refuse public repository!
    await assert.rejects(
      () => backend.uploadBackup({ archivePath, metadataPath, fileName }),
      /non-private GitHub repository/,
    );

    // Once private, upload -> verify -> list -> delete succeeds.
    isPrivate = true;
    const uploaded = await backend.uploadBackup({ archivePath, metadataPath, fileName });
    assert.equal(uploaded.encryptedBytes, 400);
    assert.equal(uploaded.verifiedRemoteBytes, 400);

    const listed = await backend.listBackups();
    assert.equal(listed.length, 1);
    assert.equal(listed[0].fileName, fileName);

    await backend.deleteBackup(listed[0]);
    const afterDelete = await backend.listBackups();
    assert.equal(afterDelete.length, 0);
  } finally {
    await rm(dir, { recursive: true, force: true });
    await server.close();
  }
});

test("runScheduledBackup and checkOffsiteHealth send redacted alerts on failure, stale runs, and size drops", async () => {
  const receivedAlerts = [];
  const webhookServer = await startMockServer((req, res, body) => {
    receivedAlerts.push({
      headers: req.headers,
      body: body.toString("utf8"),
    });
    res.writeHead(200);
    res.end("ok");
  });

  const secretDbUrl = `postgresql://backup_user:${TEST_DATABASE_PASSWORD}@prod.db.internal:5432/prod_db`;
  const secretS3Key = TEST_S3_SECRET;
  const baseEnv = {
    BACKUP_SOURCE_DATABASE_URL: secretDbUrl,
    BACKUP_ENCRYPTION_PASSPHRASE: TEST_PASSPHRASE,
    BACKUP_STORAGE_BACKEND: "s3",
    BACKUP_S3_ACCESS_KEY_ID: TEST_ACCESS_KEY_ID,
    BACKUP_S3_SECRET_ACCESS_KEY: secretS3Key,
    BACKUP_ALERT_WEBHOOK_URL: `${webhookServer.baseUrl}/alert`,
  };

  try {
    // 1. Failure alert must redact DB URL, password, encryption passphrase, and S3 keys.
    await assert.rejects(
      () => runScheduledBackup({
        env: baseEnv,
        backend: { type: "s3", uploadBackup: async () => {}, listBackups: async () => [], deleteBackup: async () => {} },
        createBackupImpl: async () => {
          throw new Error(`pg_dump failed for ${secretDbUrl} with ${TEST_PASSPHRASE} and ${secretS3Key}`);
        },
      }),
      (err) => {
        assert.doesNotMatch(
          err.message,
          new RegExp(`${TEST_DATABASE_PASSWORD}|${TEST_S3_SECRET}|${TEST_PASSPHRASE}`),
        );
        return true;
      },
    );
    assert.equal(receivedAlerts.length, 1);
    const failPayload = receivedAlerts[0].body;
    assert.doesNotMatch(
      failPayload,
      new RegExp(`${TEST_DATABASE_PASSWORD}|${TEST_S3_SECRET}|${TEST_PASSPHRASE}|prod\\.db\\.internal`),
    );
    assert.match(failPayload, /backup_failed/);

    // 2. Unexpected size drop triggers alert during scheduled backup and MUST NOT prune existing backups.
    const storedBackups = [
      { id: "same-day-good", fileName: "lucia-2026-12-11T010000Z.pgdump.enc", createdAt: "2026-12-11T01:00:00.000Z", encryptedBytes: 20_000 },
      { id: "old-1", fileName: "lucia-2026-12-10T030000Z.pgdump.enc", createdAt: "2026-12-10T03:00:00.000Z", encryptedBytes: 20_000 },
      { id: "old-2", fileName: "lucia-2026-12-09T030000Z.pgdump.enc", createdAt: "2026-12-09T03:00:00.000Z", encryptedBytes: 20_000 },
    ];
    let deleteCalled = 0;
    await assert.rejects(
      () => runScheduledBackup({
        env: baseEnv,
        now: new Date("2026-12-11T03:00:00.000Z"),
        createBackupImpl: async ({ outputPath }) => {
          await writeFile(outputPath, Buffer.alloc(1_000, 0x11));
          await writeFile(`${outputPath}.meta.json`, JSON.stringify({ format: "LPGBK001", encryptedBytes: 1_000 }));
          return { outputPath, metadataPath: `${outputPath}.meta.json`, encryptedBytes: 1_000 };
        },
        backend: {
          type: "s3",
          uploadBackup: async ({ fileName }) => {
            storedBackups.unshift({
              id: fileName,
              fileName,
              createdAt: "2026-12-11T03:00:00.000Z",
              encryptedBytes: 1_000,
            });
            return { id: fileName, fileName, encryptedBytes: 1_000, verifiedRemoteBytes: 1_000 };
          },
          listBackups: async () => [...storedBackups],
          deleteBackup: async () => {
            deleteCalled += 1;
          },
        },
      }),
      /unexpected_size_drop|dropped/,
    );
    assert.equal(deleteCalled, 0, "anomalous backup must never prune existing backups");
    assert.equal(receivedAlerts.length, 2);
    assert.match(receivedAlerts[1].body, /backup_anomaly/);
    assert.match(receivedAlerts[1].body, /unexpected_size_drop/);

    // 3. Stale/missing run triggers alert in checkOffsiteHealth.
    const health = await checkOffsiteHealth({
      env: baseEnv,
      now: new Date("2026-12-15T05:00:00.000Z"),
      backend: {
        type: "s3",
        listBackups: async () => [
          { id: "stale", fileName: "lucia-2026-12-10T030000Z.pgdump.enc", createdAt: "2026-12-10T03:00:00.000Z", encryptedBytes: 20_000 },
        ],
      },
    });
    assert.equal(health.healthy, false);
    assert.equal(receivedAlerts.length, 3);
    assert.match(receivedAlerts[2].body, /health_check_failed/);
    assert.match(receivedAlerts[2].body, /stale_backup/);

    // 4. Discord/Slack/ntfy webhook formats work cleanly and stay redacted.
    const discordResult = await sendBackupAlert({
      severity: "error",
      event: "test_redaction",
      summary: "Bearer topsecret123 ghp_1234567890abcdef123456",
      env: { ...baseEnv, BACKUP_ALERT_WEBHOOK_FORMAT: "discord" },
    });
    assert.equal(discordResult.sent, true);
    assert.equal(discordResult.format, "discord");
    const discordBody = JSON.parse(receivedAlerts[3].body);
    assert.doesNotMatch(discordBody.content, /topsecret123|ghp_1234567890/);
    assert.match(sanitizeOperatorText("https://discord.com/api/webhooks/123/secretToken"), /\[REDACTED\]/);
  } finally {
    await webhookServer.close();
  }
});
