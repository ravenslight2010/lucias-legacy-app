import crypto from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createBackup,
  redactSecrets,
  resolveBackupSourceUrl,
  resolveEncryptionPassphrase,
} from "./postgres-backup.mjs";

export const DEFAULT_RETENTION = Object.freeze({
  daily: 14,
  weekly: 8,
  monthly: 12,
});

export const DEFAULT_HEALTH_THRESHOLDS = Object.freeze({
  maxAgeHours: 26,
  minSizeRatio: 0.7,
  minBytes: 128,
  baselineWindow: 7,
});

const GITHUB_RELEASE_MAX_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB GitHub Release asset limit
const BACKUP_TIMESTAMP_PATTERN = /(\d{4}-\d{2}-\d{2}T\d{6}Z)/u;
const DEFAULT_S3_PREFIX = "lucia-postgres-backups/";
const REQUEST_TIMEOUT_MS = 120_000;

function isLoopbackHost(hostname) {
  const bare = hostname.replace(/^\[|\]$/gu, "").toLowerCase();
  return bare === "127.0.0.1" || bare === "localhost" || bare === "::1";
}

export function validateRemoteHttpsUrl(rawUrl, label) {
  if (typeof rawUrl !== "string" || rawUrl.trim().length === 0) {
    throw new Error(`${label} must be set.`);
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`${label} is not a valid URL.`);
  }
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLoopbackHost(parsed.hostname))) {
    throw new Error(`${label} must use https:// (plain http:// is allowed only for loopback tests).`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`${label} must not embed credentials in the URL.`);
  }
  return parsed;
}

export function collectSensitiveValues(env = process.env) {
  return [
    env.DATABASE_URL,
    env.BACKUP_SOURCE_DATABASE_URL,
    env.RESTORE_TARGET_DATABASE_URL,
    env.PRODUCTION_DATABASE_URL,
    env.BACKUP_ENCRYPTION_PASSPHRASE,
    env.BACKUP_S3_ACCESS_KEY_ID,
    env.BACKUP_S3_SECRET_ACCESS_KEY,
    env.BACKUP_S3_SESSION_TOKEN,
    env.BACKUP_GITHUB_TOKEN,
    env.BACKUP_ALERT_WEBHOOK_URL,
    env.GITHUB_TOKEN,
  ].filter((value) => typeof value === "string" && value.length > 0);
}

export function sanitizeOperatorText(text, extraSecrets = []) {
  return redactSecrets(text, extraSecrets)
    .replace(/\b(?:gh[pousr]_[A-Za-z0-9]{10,}|github_pat_[A-Za-z0-9_]{10,})\b/gu, "[REDACTED_TOKEN]")
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/gu, "[REDACTED_KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/giu, "Bearer [REDACTED]")
    .replace(/https:\/\/hooks\.slack\.com\/services\/[^\s"'<>]+/giu, "https://hooks.slack.com/services/[REDACTED]")
    .replace(/https:\/\/(?:canary\.|ptb\.)?discord(?:app)?\.com\/api\/webhooks\/[^\s"'<>]+/giu, "https://discord.com/api/webhooks/[REDACTED]");
}

export function formatBackupTimestamp(date = new Date()) {
  const iso = date.toISOString();
  // 2026-12-11T03:00:00.000Z -> 2026-12-11T030000Z
  return `${iso.slice(0, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`;
}

export function parseBackupTimestamp(text) {
  const match = String(text ?? "").match(BACKUP_TIMESTAMP_PATTERN);
  if (!match) return null;
  const compact = match[1];
  const iso = `${compact.slice(0, 13)}:${compact.slice(13, 15)}:${compact.slice(15, 17)}Z`;
  const parsed = new Date(iso);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parsePositiveInt(raw, fallback, label, { allowZero = false } = {}) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const value = Number(raw);
  const min = allowZero ? 0 : 1;
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`${label} must be an integer >= ${min}.`);
  }
  return value;
}

function parseNumberInRange(raw, fallback, label, { min, max }) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} must be a number between ${min} and ${max}.`);
  }
  return value;
}

export function resolveRetentionPolicy(env = process.env) {
  return {
    daily: parsePositiveInt(env.BACKUP_RETENTION_DAILY, DEFAULT_RETENTION.daily, "BACKUP_RETENTION_DAILY"),
    weekly: parsePositiveInt(env.BACKUP_RETENTION_WEEKLY, DEFAULT_RETENTION.weekly, "BACKUP_RETENTION_WEEKLY", { allowZero: true }),
    monthly: parsePositiveInt(env.BACKUP_RETENTION_MONTHLY, DEFAULT_RETENTION.monthly, "BACKUP_RETENTION_MONTHLY", { allowZero: true }),
  };
}

export function resolveHealthThresholds(env = process.env) {
  return {
    maxAgeHours: parseNumberInRange(env.BACKUP_MAX_AGE_HOURS, DEFAULT_HEALTH_THRESHOLDS.maxAgeHours, "BACKUP_MAX_AGE_HOURS", { min: 1, max: 24 * 365 }),
    minSizeRatio: parseNumberInRange(env.BACKUP_MIN_SIZE_RATIO, DEFAULT_HEALTH_THRESHOLDS.minSizeRatio, "BACKUP_MIN_SIZE_RATIO", { min: 0.05, max: 1 }),
    minBytes: parsePositiveInt(env.BACKUP_MIN_BYTES, DEFAULT_HEALTH_THRESHOLDS.minBytes, "BACKUP_MIN_BYTES"),
    baselineWindow: parsePositiveInt(env.BACKUP_BASELINE_WINDOW, DEFAULT_HEALTH_THRESHOLDS.baselineWindow, "BACKUP_BASELINE_WINDOW"),
  };
}

function utcDayKey(date) {
  return date.toISOString().slice(0, 10);
}

function utcMonthKey(date) {
  return date.toISOString().slice(0, 7);
}

function isoWeekKey(date) {
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((target - yearStart) / 86_400_000) + 1) / 7);
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function planRetention(backups, policy = DEFAULT_RETENTION) {
  const sorted = [...backups]
    .filter((entry) => entry && entry.createdAt)
    .map((entry) => ({
      ...entry,
      createdAtDate: entry.createdAt instanceof Date ? entry.createdAt : new Date(entry.createdAt),
    }))
    .filter((entry) => !Number.isNaN(entry.createdAtDate.getTime()))
    .sort((a, b) => b.createdAtDate.getTime() - a.createdAtDate.getTime());

  if (sorted.length === 0) {
    return { keep: [], prune: [] };
  }

  const keepIds = new Set();
  const dailyBuckets = new Set();
  const weeklyBuckets = new Set();
  const monthlyBuckets = new Set();

  // Always retain the newest backup regardless of age.
  keepIds.add(sorted[0].id);

  for (const entry of sorted) {
    const day = utcDayKey(entry.createdAtDate);
    if (!dailyBuckets.has(day) && dailyBuckets.size < policy.daily) {
      dailyBuckets.add(day);
      keepIds.add(entry.id);
    }

    const week = isoWeekKey(entry.createdAtDate);
    if (!weeklyBuckets.has(week) && weeklyBuckets.size < policy.weekly) {
      weeklyBuckets.add(week);
      keepIds.add(entry.id);
    }

    const month = utcMonthKey(entry.createdAtDate);
    if (!monthlyBuckets.has(month) && monthlyBuckets.size < policy.monthly) {
      monthlyBuckets.add(month);
      keepIds.add(entry.id);
    }
  }

  const keep = [];
  const prune = [];
  for (const entry of sorted) {
    const clean = { ...entry };
    delete clean.createdAtDate;
    if (keepIds.has(entry.id)) {
      keep.push(clean);
    } else {
      prune.push(clean);
    }
  }
  return { keep, prune };
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]
    : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function evaluateBackupHealth(backups, options = {}) {
  const {
    now = new Date(),
    maxAgeHours = DEFAULT_HEALTH_THRESHOLDS.maxAgeHours,
    minSizeRatio = DEFAULT_HEALTH_THRESHOLDS.minSizeRatio,
    minBytes = DEFAULT_HEALTH_THRESHOLDS.minBytes,
    baselineWindow = DEFAULT_HEALTH_THRESHOLDS.baselineWindow,
  } = options;

  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const sorted = [...backups]
    .filter((entry) => entry && entry.createdAt)
    .map((entry) => ({
      ...entry,
      createdAtMs: (entry.createdAt instanceof Date ? entry.createdAt : new Date(entry.createdAt)).getTime(),
    }))
    .filter((entry) => Number.isFinite(entry.createdAtMs))
    .sort((a, b) => b.createdAtMs - a.createdAtMs);

  const issues = [];
  if (sorted.length === 0) {
    issues.push({
      code: "missing_backups",
      message: "No encrypted backups were found in offsite storage.",
    });
    return {
      healthy: false,
      backupCount: 0,
      latest: null,
      ageHours: null,
      baselineMedianBytes: null,
      sizeRatio: null,
      issues,
    };
  }

  const latest = sorted[0];
  const ageHours = Math.max(0, Number(((nowMs - latest.createdAtMs) / 3_600_000).toFixed(2)));

  if (ageHours > maxAgeHours) {
    issues.push({
      code: "stale_backup",
      message: `Latest offsite backup is ${ageHours}h old, exceeding the ${maxAgeHours}h freshness threshold (possible missing scheduled run).`,
    });
  }

  if (!Number.isFinite(latest.encryptedBytes) || latest.encryptedBytes < minBytes) {
    issues.push({
      code: "below_min_bytes",
      message: `Latest encrypted backup size (${latest.encryptedBytes ?? 0} bytes) is below the minimum floor (${minBytes} bytes).`,
    });
  }

  const priorSizes = sorted
    .slice(1, 1 + baselineWindow)
    .map((entry) => entry.encryptedBytes)
    .filter((bytes) => Number.isFinite(bytes) && bytes > 0);
  const baselineMedianBytes = median(priorSizes);
  const sizeRatio = baselineMedianBytes && baselineMedianBytes > 0
    ? Number((latest.encryptedBytes / baselineMedianBytes).toFixed(4))
    : null;

  if (sizeRatio !== null && sizeRatio < minSizeRatio) {
    const dropPct = ((1 - sizeRatio) * 100).toFixed(1);
    issues.push({
      code: "unexpected_size_drop",
      message: `Latest encrypted backup (${latest.encryptedBytes} bytes) dropped ${dropPct}% below the recent median (${baselineMedianBytes} bytes; minimum ratio ${minSizeRatio}).`,
    });
  }

  const latestSummary = { ...latest };
  delete latestSummary.createdAtMs;

  return {
    healthy: issues.length === 0,
    backupCount: sorted.length,
    latest: latestSummary,
    ageHours,
    baselineMedianBytes,
    sizeRatio,
    issues,
  };
}

// --- AWS SigV4 helpers for zero-dependency S3-compatible storage (R2, B2, S3, MinIO) ---

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function hmacSha256(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(value) {
  return encodeURIComponent(value).replace(/[!'()*]/gu, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeS3Path(rawPath) {
  return rawPath
    .split("/")
    .map((segment) => encodeRfc3986(segment))
    .join("/");
}

export function signAwsV4Request({
  method,
  url,
  region,
  service = "s3",
  accessKeyId,
  secretAccessKey,
  sessionToken,
  headers = {},
  payloadHash = sha256Hex(""),
  now = new Date(),
}) {
  const parsed = url instanceof URL ? url : new URL(url);
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/gu, "");
  const dateStamp = amzDate.slice(0, 8);

  const normalizedHeaders = new Map();
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null) {
      normalizedHeaders.set(k.toLowerCase(), String(v).trim().replace(/\s+/gu, " "));
    }
  }
  normalizedHeaders.set("host", parsed.host);
  normalizedHeaders.set("x-amz-date", amzDate);
  normalizedHeaders.set("x-amz-content-sha256", payloadHash);
  if (sessionToken) {
    normalizedHeaders.set("x-amz-security-token", sessionToken);
  }

  const sortedHeaderKeys = [...normalizedHeaders.keys()].sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${normalizedHeaders.get(k)}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const queryPairs = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    queryPairs.push([encodeRfc3986(k), encodeRfc3986(v)]);
  }
  const codePointCompare = (left, right) => (left < right ? -1 : left > right ? 1 : 0);
  queryPairs.sort((a, b) => (a[0] === b[0] ? codePointCompare(a[1], b[1]) : codePointCompare(a[0], b[0])));
  const canonicalQueryString = queryPairs.map(([k, v]) => `${k}=${v}`).join("&");

  const canonicalUri = parsed.pathname || "/";
  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const outHeaders = {};
  for (const [k, v] of normalizedHeaders.entries()) {
    if (k !== "host") outHeaders[k] = v;
  }
  outHeaders.authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return outHeaders;
}

function decodeXmlEntities(text) {
  return text
    .replace(/&lt;/gu, "<")
    .replace(/&gt;/gu, ">")
    .replace(/&quot;/gu, '"')
    .replace(/&apos;/gu, "'")
    .replace(/&amp;/gu, "&");
}

export function parseS3ListXml(xml) {
  const objects = [];
  const contentBlocks = xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/gu);
  for (const match of contentBlocks) {
    const block = match[1];
    const keyMatch = block.match(/<Key>([\s\S]*?)<\/Key>/u);
    const sizeMatch = block.match(/<Size>(\d+)<\/Size>/u);
    const lastModifiedMatch = block.match(/<LastModified>([\s\S]*?)<\/LastModified>/u);
    if (!keyMatch) continue;
    objects.push({
      key: decodeXmlEntities(keyMatch[1]),
      size: sizeMatch ? Number(sizeMatch[1]) : 0,
      lastModified: lastModifiedMatch ? decodeXmlEntities(lastModifiedMatch[1]) : null,
    });
  }
  const truncatedMatch = xml.match(/<IsTruncated>(true|false)<\/IsTruncated>/iu);
  const tokenMatch = xml.match(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/u);
  return {
    objects,
    isTruncated: truncatedMatch ? truncatedMatch[1].toLowerCase() === "true" : false,
    nextContinuationToken: tokenMatch ? decodeXmlEntities(tokenMatch[1]) : null,
  };
}

export function createS3Backend(env = process.env, { fetchImpl = fetch } = {}) {
  const endpointUrl = validateRemoteHttpsUrl(env.BACKUP_S3_ENDPOINT, "BACKUP_S3_ENDPOINT");
  const bucket = String(env.BACKUP_S3_BUCKET ?? "").trim();
  if (!bucket || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/u.test(bucket)) {
    throw new Error("BACKUP_S3_BUCKET must be a valid bucket name.");
  }
  const accessKeyId = String(env.BACKUP_S3_ACCESS_KEY_ID ?? "").trim();
  const secretAccessKey = String(env.BACKUP_S3_SECRET_ACCESS_KEY ?? "").trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("BACKUP_S3_ACCESS_KEY_ID and BACKUP_S3_SECRET_ACCESS_KEY must be set for S3 storage.");
  }
  const sessionToken = String(env.BACKUP_S3_SESSION_TOKEN ?? "").trim() || undefined;
  const region = String(env.BACKUP_S3_REGION ?? "auto").trim() || "auto";
  const rawPrefix = String(env.BACKUP_S3_PREFIX ?? DEFAULT_S3_PREFIX).trim().replace(/^\/+/u, "");
  const prefix = rawPrefix.length === 0 || rawPrefix.endsWith("/") ? rawPrefix : `${rawPrefix}/`;

  const basePath = endpointUrl.pathname.replace(/\/+$/u, "");

  function buildObjectUrl(key, query = {}) {
    const url = new URL(endpointUrl.origin);
    url.pathname = key
      ? `${basePath}/${encodeRfc3986(bucket)}/${encodeS3Path(key)}`
      : `${basePath}/${encodeRfc3986(bucket)}`;
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
    }
    return url;
  }

  async function s3Request({ method, key = "", query = {}, body = null, contentType }) {
    const url = buildObjectUrl(key, query);
    const bodyBuffer = body === null ? null : Buffer.isBuffer(body) ? body : Buffer.from(body);
    const payloadHash = sha256Hex(bodyBuffer ?? "");
    const extraHeaders = {};
    if (contentType) extraHeaders["content-type"] = contentType;
    if (bodyBuffer !== null) extraHeaders["content-length"] = String(bodyBuffer.length);

    const headers = signAwsV4Request({
      method,
      url,
      region,
      accessKeyId,
      secretAccessKey,
      sessionToken,
      headers: extraHeaders,
      payloadHash,
    });

    const response = await fetchImpl(url, {
      method,
      headers,
      body: bodyBuffer,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response;
  }

  return {
    type: "s3",
    async uploadBackup({ archivePath, metadataPath, fileName }) {
      const archiveBytes = await readFile(archivePath);
      const metadataBytes = await readFile(metadataPath);
      const archiveKey = `${prefix}${fileName}`;
      const metadataKey = `${archiveKey}.meta.json`;

      const putArchive = await s3Request({
        method: "PUT",
        key: archiveKey,
        body: archiveBytes,
        contentType: "application/octet-stream",
      });
      if (!putArchive.ok) {
        throw new Error(`S3 upload of encrypted archive failed with HTTP ${putArchive.status}.`);
      }

      const putMeta = await s3Request({
        method: "PUT",
        key: metadataKey,
        body: metadataBytes,
        contentType: "application/json",
      });
      if (!putMeta.ok) {
        await s3Request({ method: "DELETE", key: archiveKey }).catch(() => {});
        throw new Error(`S3 upload of backup metadata failed with HTTP ${putMeta.status}.`);
      }

      // Post-upload verification: confirm remote archive exists and size matches exactly.
      const headArchive = await s3Request({ method: "HEAD", key: archiveKey });
      if (!headArchive.ok) {
        throw new Error(`Post-upload verification failed: S3 HeadObject returned HTTP ${headArchive.status}.`);
      }
      const remoteBytes = Number(headArchive.headers.get("content-length") ?? -1);
      if (remoteBytes !== archiveBytes.length) {
        throw new Error(`Post-upload verification failed: remote size (${remoteBytes}) does not match local archive (${archiveBytes.length}).`);
      }

      const headMeta = await s3Request({ method: "HEAD", key: metadataKey });
      if (!headMeta.ok) {
        throw new Error(`Post-upload verification failed: S3 metadata HeadObject returned HTTP ${headMeta.status}.`);
      }

      return {
        id: archiveKey,
        fileName,
        archiveKey,
        metadataKey,
        encryptedBytes: archiveBytes.length,
        verifiedRemoteBytes: remoteBytes,
      };
    },

    async listBackups() {
      const backups = [];
      let continuationToken = null;

      do {
        const query = {
          "list-type": "2",
          prefix,
          ...(continuationToken ? { "continuation-token": continuationToken } : {}),
        };
        const response = await s3Request({ method: "GET", query });
        if (!response.ok) {
          throw new Error(`S3 ListObjectsV2 failed with HTTP ${response.status}.`);
        }
        const xml = await response.text();
        const page = parseS3ListXml(xml);
        for (const obj of page.objects) {
          if (!obj.key.endsWith(".pgdump.enc")) continue;
          const fileName = path.posix.basename(obj.key);
          const createdAt = parseBackupTimestamp(fileName) ?? (obj.lastModified ? new Date(obj.lastModified) : null);
          if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
          backups.push({
            id: obj.key,
            fileName,
            archiveKey: obj.key,
            metadataKey: `${obj.key}.meta.json`,
            createdAt: createdAt.toISOString(),
            encryptedBytes: obj.size,
          });
        }
        continuationToken = page.isTruncated ? page.nextContinuationToken : null;
      } while (continuationToken);

      return backups.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },

    async deleteBackup(entry) {
      const archiveKey = entry.archiveKey ?? entry.id;
      const metadataKey = entry.metadataKey ?? `${archiveKey}.meta.json`;
      const delArchive = await s3Request({ method: "DELETE", key: archiveKey });
      if (!delArchive.ok && delArchive.status !== 404) {
        throw new Error(`S3 DeleteObject failed for archive with HTTP ${delArchive.status}.`);
      }
      const delMeta = await s3Request({ method: "DELETE", key: metadataKey });
      if (!delMeta.ok && delMeta.status !== 404) {
        throw new Error(`S3 DeleteObject failed for metadata with HTTP ${delMeta.status}.`);
      }
    },
  };
}

// --- Separate Private GitHub Repository (Releases Assets) Backend ---

export function createGitHubReleasesBackend(env = process.env, { fetchImpl = fetch } = {}) {
  const repo = String(env.BACKUP_GITHUB_REPO ?? "").trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repo)) {
    throw new Error("BACKUP_GITHUB_REPO must be set in owner/repo format.");
  }
  const currentAppRepo = String(env.GITHUB_REPOSITORY ?? "").trim();
  if (currentAppRepo && repo.toLowerCase() === currentAppRepo.toLowerCase()) {
    throw new Error(
      "Refusing to store database backups in the application repository; use a separate private GitHub repository.",
    );
  }
  const token = String(env.BACKUP_GITHUB_TOKEN ?? "").trim();
  if (!token) {
    throw new Error("BACKUP_GITHUB_TOKEN must be set for GitHub Releases offsite storage.");
  }
  const apiUrl = validateRemoteHttpsUrl(env.BACKUP_GITHUB_API_URL ?? "https://api.github.com", "BACKUP_GITHUB_API_URL");
  const apiBase = apiUrl.toString().replace(/\/+$/u, "");

  function ghHeaders(extra = {}) {
    return {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "x-github-api-version": "2022-11-28",
      "user-agent": "lucia-postgres-backup-offsite",
      ...extra,
    };
  }

  async function assertPrivateRepo() {
    const response = await fetchImpl(`${apiBase}/repos/${repo}`, {
      method: "GET",
      headers: ghHeaders(),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`GitHub repository preflight check failed with HTTP ${response.status}.`);
    }
    const info = await response.json();
    if (info?.private !== true) {
      throw new Error(
        "Refusing to upload encrypted backups to a non-private GitHub repository. Target repository must be private.",
      );
    }
  }

  async function uploadAsset(uploadUrlTemplate, assetName, bytes, contentType) {
    const uploadBase = uploadUrlTemplate.replace(/\{[^}]*\}/gu, "");
    const uploadUrl = new URL(uploadBase);
    validateRemoteHttpsUrl(uploadUrl.toString(), "GitHub release upload_url");
    uploadUrl.searchParams.set("name", assetName);

    const response = await fetchImpl(uploadUrl, {
      method: "POST",
      headers: ghHeaders({
        "content-type": contentType,
        "content-length": String(bytes.length),
      }),
      body: bytes,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`GitHub release asset upload (${assetName}) failed with HTTP ${response.status}.`);
    }
    const asset = await response.json();
    if (asset?.size !== bytes.length) {
      throw new Error(
        `Post-upload verification failed: GitHub asset size (${asset?.size ?? "unknown"}) does not match local file (${bytes.length}).`,
      );
    }
    return asset;
  }

  return {
    type: "github-releases",
    async uploadBackup({ archivePath, metadataPath, fileName }) {
      const archiveInfo = await stat(archivePath);
      if (archiveInfo.size > GITHUB_RELEASE_MAX_BYTES) {
        throw new Error(
          `Encrypted archive (${archiveInfo.size} bytes) exceeds GitHub Releases 2 GiB per-asset limit; use BACKUP_STORAGE_BACKEND=s3 (e.g. Cloudflare R2 or Backblaze B2).`,
        );
      }
      await assertPrivateRepo();

      const stamp = parseBackupTimestamp(fileName);
      const tagName = `backup-${stamp ? formatBackupTimestamp(stamp) : formatBackupTimestamp(new Date())}`;

      const createRes = await fetchImpl(`${apiBase}/repos/${repo}/releases`, {
        method: "POST",
        headers: ghHeaders({ "content-type": "application/json" }),
        body: JSON.stringify({
          tag_name: tagName,
          name: tagName,
          body: "Automated encrypted PostgreSQL logical backup (AES-256-GCM). No credentials or plaintext data.",
          draft: false,
          prerelease: false,
        }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!createRes.ok) {
        throw new Error(`GitHub release creation failed with HTTP ${createRes.status}.`);
      }
      const release = await createRes.json();

      try {
        const archiveBytes = await readFile(archivePath);
        const metadataBytes = await readFile(metadataPath);
        const archiveAsset = await uploadAsset(
          release.upload_url,
          fileName,
          archiveBytes,
          "application/octet-stream",
        );
        await uploadAsset(
          release.upload_url,
          `${fileName}.meta.json`,
          metadataBytes,
          "application/json",
        );

        return {
          id: tagName,
          releaseId: release.id,
          tagName,
          fileName,
          encryptedBytes: archiveBytes.length,
          verifiedRemoteBytes: archiveAsset.size,
        };
      } catch (error) {
        await fetchImpl(`${apiBase}/repos/${repo}/releases/${release.id}`, {
          method: "DELETE",
          headers: ghHeaders(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }).catch(() => {});
        await fetchImpl(`${apiBase}/repos/${repo}/git/refs/tags/${encodeURIComponent(tagName)}`, {
          method: "DELETE",
          headers: ghHeaders(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        }).catch(() => {});
        throw error;
      }
    },

    async listBackups() {
      const backups = [];
      for (let page = 1; page <= 10; page += 1) {
        const response = await fetchImpl(`${apiBase}/repos/${repo}/releases?per_page=100&page=${page}`, {
          method: "GET",
          headers: ghHeaders(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!response.ok) {
          throw new Error(`GitHub list releases failed with HTTP ${response.status}.`);
        }
        const releases = await response.json();
        if (!Array.isArray(releases) || releases.length === 0) break;

        for (const release of releases) {
          if (!String(release.tag_name ?? "").startsWith("backup-")) continue;
          const archiveAsset = (release.assets ?? []).find((asset) =>
            String(asset?.name ?? "").endsWith(".pgdump.enc"),
          );
          if (!archiveAsset) continue;
          const createdAt = parseBackupTimestamp(archiveAsset.name)
            ?? parseBackupTimestamp(release.tag_name)
            ?? (release.created_at ? new Date(release.created_at) : null);
          if (!createdAt || Number.isNaN(createdAt.getTime())) continue;
          backups.push({
            id: release.tag_name,
            releaseId: release.id,
            tagName: release.tag_name,
            fileName: archiveAsset.name,
            createdAt: createdAt.toISOString(),
            encryptedBytes: Number(archiveAsset.size ?? 0),
          });
        }
        if (releases.length < 100) break;
      }
      return backups.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    },

    async deleteBackup(entry) {
      if (!entry.releaseId) {
        throw new Error("Cannot delete GitHub release backup without releaseId.");
      }
      const delRelease = await fetchImpl(`${apiBase}/repos/${repo}/releases/${entry.releaseId}`, {
        method: "DELETE",
        headers: ghHeaders(),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!delRelease.ok && delRelease.status !== 404) {
        throw new Error(`GitHub delete release failed with HTTP ${delRelease.status}.`);
      }
      const tagName = entry.tagName ?? entry.id;
      if (tagName) {
        const delTag = await fetchImpl(`${apiBase}/repos/${repo}/git/refs/tags/${encodeURIComponent(tagName)}`, {
          method: "DELETE",
          headers: ghHeaders(),
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (!delTag.ok && delTag.status !== 404 && delTag.status !== 422) {
          throw new Error(`GitHub delete tag failed with HTTP ${delTag.status}.`);
        }
      }
    },
  };
}

export function resolveOffsiteBackend(env = process.env, options = {}) {
  const backend = String(env.BACKUP_STORAGE_BACKEND ?? "").trim().toLowerCase();
  if (backend === "s3") {
    return createS3Backend(env, options);
  }
  if (backend === "github-releases") {
    return createGitHubReleasesBackend(env, options);
  }
  throw new Error(
    "BACKUP_STORAGE_BACKEND must be set to \"s3\" (Cloudflare R2, Backblaze B2, AWS S3) or \"github-releases\" (separate private GitHub repo).",
  );
}

// --- Redacted Webhook Alerting (Discord, Slack, ntfy, or generic JSON) ---

function detectWebhookFormat(urlString, explicitFormat) {
  const normalized = String(explicitFormat ?? "").trim().toLowerCase();
  if (normalized) {
    if (!["json", "slack", "discord", "ntfy"].includes(normalized)) {
      throw new Error("BACKUP_ALERT_WEBHOOK_FORMAT must be one of: json, slack, discord, ntfy.");
    }
    return normalized;
  }
  let host = "";
  let path = "";
  try {
    const url = new URL(urlString);
    host = url.hostname.toLowerCase();
    path = url.pathname.toLowerCase();
  } catch {
    return "json";
  }
  if ((host === "discord.com" || host === "discordapp.com") && path.startsWith("/api/webhooks/")) {
    return "discord";
  }
  if (host === "hooks.slack.com") {
    return "slack";
  }
  if (host === "ntfy.sh") {
    return "ntfy";
  }
  return "json";
}

export async function sendBackupAlert({
  severity = "error",
  event,
  summary,
  details = {},
  env = process.env,
  fetchImpl = fetch,
}) {
  const webhookRaw = String(env.BACKUP_ALERT_WEBHOOK_URL ?? "").trim();
  if (!webhookRaw) {
    return { sent: false, reason: "no_webhook_configured" };
  }
  const webhookUrl = validateRemoteHttpsUrl(webhookRaw, "BACKUP_ALERT_WEBHOOK_URL");
  const secrets = collectSensitiveValues(env);
  const format = detectWebhookFormat(webhookUrl.toString(), env.BACKUP_ALERT_WEBHOOK_FORMAT);

  const safeSummary = sanitizeOperatorText(summary, secrets);
  const safeDetails = JSON.parse(sanitizeOperatorText(JSON.stringify(details), secrets));
  const timestamp = new Date().toISOString();
  const prefix = severity === "ok" ? "[OK]" : severity === "warning" ? "[WARN]" : "[ALERT]";
  const headline = `${prefix} PostgreSQL Backup (${event}): ${safeSummary}`;

  let headers;
  let body;
  if (format === "discord") {
    headers = { "content-type": "application/json" };
    body = JSON.stringify({ content: headline.slice(0, 1900) });
  } else if (format === "slack") {
    headers = { "content-type": "application/json" };
    body = JSON.stringify({ text: headline });
  } else if (format === "ntfy") {
    headers = {
      "content-type": "text/plain; charset=utf-8",
      Title: `PostgreSQL Backup ${severity.toUpperCase()}`,
      Priority: severity === "error" ? "high" : "default",
    };
    body = `${headline}\nTimestamp: ${timestamp}`;
  } else {
    headers = { "content-type": "application/json" };
    body = JSON.stringify({
      service: "lucia-postgres-backup",
      severity,
      event,
      timestamp,
      summary: safeSummary,
      details: safeDetails,
    });
  }

  const response = await fetchImpl(webhookUrl, {
    method: "POST",
    headers,
    body,
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    throw new Error(`Alert webhook delivery failed with HTTP ${response.status}.`);
  }
  return { sent: true, format, status: response.status };
}

// --- High-level Orchestration Commands ---

export async function runScheduledBackup({
  env = process.env,
  dryRunPrune = false,
  noPrune = false,
  now = new Date(),
  backend,
  createBackupImpl = createBackup,
  fetchImpl = fetch,
  clientTools,
} = {}) {
  const secrets = collectSensitiveValues(env);
  let tempDir = null;

  try {
    // Preflight checks before spawning pg_dump.
    resolveBackupSourceUrl(env);
    await resolveEncryptionPassphrase(env);
    const retentionPolicy = resolveRetentionPolicy(env);
    const healthThresholds = resolveHealthThresholds(env);
    const storage = backend ?? resolveOffsiteBackend(env, { fetchImpl });

    tempDir = await mkdtemp(path.join(tmpdir(), "lucia-scheduled-backup-"));
    const stamp = formatBackupTimestamp(now);
    const fileName = `lucia-${stamp}.pgdump.enc`;
    const localArchivePath = path.join(tempDir, fileName);

    const created = await createBackupImpl({
      outputPath: localArchivePath,
      env,
      clientTools,
    });

    const uploaded = await storage.uploadBackup({
      archivePath: created.outputPath,
      metadataPath: created.metadataPath,
      fileName,
    });

    const allBackups = await storage.listBackups();
    const health = evaluateBackupHealth(allBackups, {
      now,
      ...healthThresholds,
    });

    // Never prune existing known-good backups when the latest run failed health checks.
    if (!health.healthy) {
      const issueSummary = health.issues.map((i) => i.message).join(" ");
      await sendBackupAlert({
        severity: "error",
        event: "backup_anomaly",
        summary: issueSummary,
        details: {
          backend: storage.type,
          fileName,
          encryptedBytes: uploaded.encryptedBytes,
          baselineMedianBytes: health.baselineMedianBytes,
          sizeRatio: health.sizeRatio,
          issues: health.issues,
        },
        env,
        fetchImpl,
      }).catch(() => {});
      throw new Error(`Backup uploaded but health check flagged anomalies: ${issueSummary}`);
    }

    let prunedIds = [];
    let retentionPlan = null;
    if (!noPrune) {
      retentionPlan = planRetention(allBackups, retentionPolicy);
      if (!dryRunPrune) {
        for (const expired of retentionPlan.prune) {
          await storage.deleteBackup(expired);
          prunedIds.push(expired.id);
        }
      }
    }

    if (String(env.BACKUP_ALERT_ON_SUCCESS ?? "").toLowerCase() === "true") {
      await sendBackupAlert({
        severity: "ok",
        event: "backup_succeeded",
        summary: `Encrypted backup ${fileName} (${uploaded.encryptedBytes} bytes) uploaded to ${storage.type}; ${prunedIds.length} expired backup(s) pruned.`,
        details: {
          backend: storage.type,
          fileName,
          encryptedBytes: uploaded.encryptedBytes,
          prunedCount: prunedIds.length,
        },
        env,
        fetchImpl,
      }).catch(() => {});
    }

    return {
      ok: true,
      backend: storage.type,
      fileName,
      uploaded,
      health,
      prunedCount: prunedIds.length,
      prunedIds,
      dryRunPrune,
      retainedCount: retentionPlan ? retentionPlan.keep.length : allBackups.length,
    };
  } catch (error) {
    const safeMessage = sanitizeOperatorText(error?.message ?? String(error), secrets);
    if (!safeMessage.startsWith("Backup uploaded but health check flagged anomalies:")) {
      await sendBackupAlert({
        severity: "error",
        event: "backup_failed",
        summary: safeMessage,
        details: {
          backend: String(env.BACKUP_STORAGE_BACKEND ?? "unconfigured"),
        },
        env,
        fetchImpl,
      }).catch(() => {});
    }
    throw new Error(safeMessage);
  } finally {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true }).catch(() => {});
    }
  }
}

export async function checkOffsiteHealth({
  env = process.env,
  now = new Date(),
  backend,
  fetchImpl = fetch,
} = {}) {
  const secrets = collectSensitiveValues(env);
  try {
    const thresholds = resolveHealthThresholds(env);
    const storage = backend ?? resolveOffsiteBackend(env, { fetchImpl });
    const backups = await storage.listBackups();
    const health = evaluateBackupHealth(backups, { now, ...thresholds });

    if (!health.healthy) {
      const issueSummary = health.issues.map((i) => i.message).join(" ");
      await sendBackupAlert({
        severity: "error",
        event: "health_check_failed",
        summary: issueSummary,
        details: {
          backend: storage.type,
          backupCount: health.backupCount,
          ageHours: health.ageHours,
          baselineMedianBytes: health.baselineMedianBytes,
          sizeRatio: health.sizeRatio,
          issues: health.issues,
        },
        env,
        fetchImpl,
      }).catch(() => {});
    }

    return {
      backend: storage.type,
      ...health,
    };
  } catch (error) {
    const safeMessage = sanitizeOperatorText(error?.message ?? String(error), secrets);
    await sendBackupAlert({
      severity: "error",
      event: "health_check_error",
      summary: safeMessage,
      details: {
        backend: String(env.BACKUP_STORAGE_BACKEND ?? "unconfigured"),
      },
      env,
      fetchImpl,
    }).catch(() => {});
    throw new Error(safeMessage);
  }
}

export async function pruneOffsiteBackups({
  env = process.env,
  dryRun = false,
  backend,
  fetchImpl = fetch,
} = {}) {
  const policy = resolveRetentionPolicy(env);
  const storage = backend ?? resolveOffsiteBackend(env, { fetchImpl });
  const backups = await storage.listBackups();
  const plan = planRetention(backups, policy);
  const deletedIds = [];
  if (!dryRun) {
    for (const entry of plan.prune) {
      await storage.deleteBackup(entry);
      deletedIds.push(entry.id);
    }
  }
  return {
    backend: storage.type,
    policy,
    dryRun,
    keptCount: plan.keep.length,
    pruneCandidateCount: plan.prune.length,
    deletedCount: deletedIds.length,
    deletedIds,
  };
}

export async function listOffsiteBackups({
  env = process.env,
  backend,
  fetchImpl = fetch,
} = {}) {
  const storage = backend ?? resolveOffsiteBackend(env, { fetchImpl });
  const backups = await storage.listBackups();
  return {
    backend: storage.type,
    count: backups.length,
    backups,
  };
}

export function parseOffsiteCliArgs(argv) {
  const [command, ...rest] = argv;
  if (!command || command === "--help" || command === "-h") {
    return { command: "help", flags: {} };
  }
  const allowedFlags = {
    run: new Set(["--dry-run-prune", "--no-prune"]),
    "check-health": new Set([]),
    prune: new Set(["--dry-run"]),
    list: new Set([]),
  };
  if (!allowedFlags[command]) {
    throw new Error("Unknown command; run with --help for usage.");
  }
  const flags = {};
  const seen = new Set();
  for (const token of rest) {
    if (token === "--passphrase" || token.startsWith("--passphrase=") || token.startsWith("--token")) {
      throw new Error("Do not pass secrets on the command line; inject them through environment variables.");
    }
    if (!allowedFlags[command].has(token) || seen.has(token)) {
      throw new Error("Unknown argument or duplicate flag; run with --help for usage.");
    }
    seen.add(token);
    if (token === "--dry-run") flags.dryRun = true;
    if (token === "--dry-run-prune") flags.dryRunPrune = true;
    if (token === "--no-prune") flags.noPrune = true;
  }
  return { command, flags };
}

function usage() {
  return [
    "Usage: node scripts/src/postgres-backup-offsite.mjs <command> [options]",
    "",
    "Commands:",
    "  run [--dry-run-prune] [--no-prune]   Dump, encrypt, verify, upload offsite, check size/age, prune",
    "  check-health                         Verify offsite backups exist, are fresh, and did not drop in size",
    "  prune [--dry-run]                    Apply GFS retention policy (14 daily / 8 weekly / 12 monthly)",
    "  list                                 List encrypted backups stored in offsite storage",
    "",
    "Storage backend (select one):",
    "  BACKUP_STORAGE_BACKEND=s3",
    "    BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, BACKUP_S3_SECRET_ACCESS_KEY",
    "    Optional: BACKUP_S3_REGION (default: auto), BACKUP_S3_PREFIX (default: lucia-postgres-backups/)",
    "  BACKUP_STORAGE_BACKEND=github-releases",
    "    BACKUP_GITHUB_REPO (separate private owner/repo), BACKUP_GITHUB_TOKEN",
    "",
    "Alerting & thresholds (optional):",
    "  BACKUP_ALERT_WEBHOOK_URL             Discord, Slack, ntfy.sh, or generic JSON webhook URL",
    "  BACKUP_ALERT_WEBHOOK_FORMAT          json | slack | discord | ntfy (auto-detected if omitted)",
    "  BACKUP_ALERT_ON_SUCCESS              Set to \"true\" to send a notification on successful runs",
    "  BACKUP_MAX_AGE_HOURS                 Max hours before missing-run alert (default: 26)",
    "  BACKUP_MIN_SIZE_RATIO                Min ratio vs recent median size (default: 0.7)",
    "  BACKUP_RETENTION_DAILY/WEEKLY/MONTHLY  GFS counts (default: 14 / 8 / 12)",
  ].join("\n");
}

async function runCli(argv = process.argv.slice(2)) {
  const { command, flags } = parseOffsiteCliArgs(argv);
  if (command === "help") {
    process.stdout.write(`${usage()}\n`);
    return;
  }
  let result;
  if (command === "run") {
    result = await runScheduledBackup(flags);
  } else if (command === "check-health") {
    result = await checkOffsiteHealth(flags);
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    if (!result.healthy) {
      process.exitCode = 1;
    }
    return;
  } else if (command === "prune") {
    result = await pruneOffsiteBackups(flags);
  } else if (command === "list") {
    result = await listOffsiteBackups(flags);
  } else {
    throw new Error(`Unknown command "${command}". Run with --help for usage.`);
  }
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runCli().catch((error) => {
    const safeMessage = sanitizeOperatorText(error?.message ?? String(error), collectSensitiveValues(process.env));
    process.stderr.write(`postgres-backup-offsite error: ${safeMessage}\n`);
    process.exitCode = 1;
  });
}
