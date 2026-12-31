import { hostname } from "node:os";
import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, resolve } from "node:path";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;
const MAX_ATTEMPTS_TO_SCAN = 2_000;
const ATTEMPT_ID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const storagePath = (root) => resolve(root, ".local", "browser-verification-attempts");

function attemptDirectory(directory) {
  const fullPath = resolve(directory);
  const parent = dirname(fullPath);
  if (
    !ATTEMPT_ID.test(basename(fullPath))
    || basename(parent) !== "browser-verification-attempts"
    || basename(dirname(parent)) !== ".local"
  ) {
    throw new Error("Invalid browser attempt directory.");
  }
  return fullPath;
}

function writeNewFile(path, value) {
  const fd = openSync(path, "wx", 0o600);
  try {
    writeFileSync(fd, `${JSON.stringify(value)}\n`, "utf8");
  } finally {
    closeSync(fd);
  }
}

/** Record which process owns a startup or reporter attempt without replacing a prior claim. */
export function writeBrowserAttemptOwner(directory, claimed = false) {
  const target = attemptDirectory(directory);
  const info = lstatSync(target);
  if (!info.isDirectory() || info.isSymbolicLink()) {
    throw new Error("Invalid browser attempt directory.");
  }
  const owner = {
    pid: process.pid,
    host: hostname(),
    recordedAt: new Date().toISOString(),
  };
  const marker = claimed ? "reporter-owner.json" : "startup-owner.json";
  writeNewFile(resolve(target, marker), owner);
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function processIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function hasLiveOwner(directory) {
  for (const marker of ["startup-owner.json", "reporter-owner.json"]) {
    const ownerPath = resolve(directory, marker);
    if (!existsSync(ownerPath)) continue;
    const owner = readJson(ownerPath);
    if (!owner) return true;
    if (
      typeof owner.host !== "string"
      || !Number.isSafeInteger(owner.pid)
      || owner.pid <= 0
    ) {
      return true;
    }
    // A different host may still be running against a shared workspace volume.
    if (owner.host !== hostname() || processIsAlive(owner.pid)) return true;
  }
  return false;
}

function attemptAgeMs(directory, now) {
  const start = readJson(resolve(directory, "start.json"));
  if (start?.schemaVersion !== 1 || start.attemptId !== basename(directory)) return null;
  const startedAt = Date.parse(start?.startedAt ?? "");
  if (Number.isFinite(startedAt)) return now - startedAt;
  return null;
}

/**
 * Remove only expired, UUID-named attempt directories. Active attempts and
 * malformed metadata are retained; cleanup failures never block diagnostics.
 */
export function cleanupBrowserAttempts({ root, now = Date.now() }) {
  const storage = storagePath(root);
  if (!existsSync(storage)) {
    return { deletedFiles: 0, failures: [], truncated: false, deferredAttempts: 0 };
  }

  let rootInfo;
  let entries;
  try {
    rootInfo = lstatSync(storage);
    if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) {
      return { deletedFiles: 0, failures: ["invalid-storage"], truncated: false, deferredAttempts: 0 };
    }
    entries = readdirSync(storage, { withFileTypes: true });
  } catch {
    return { deletedFiles: 0, failures: ["storage-unavailable"], truncated: false, deferredAttempts: 0 };
  }

  const truncated = entries.length > MAX_ATTEMPTS_TO_SCAN;
  const candidates = entries.slice(0, MAX_ATTEMPTS_TO_SCAN);
  let deletedFiles = 0;
  let deferredAttempts = 0;
  const failures = [];

  for (const entry of candidates) {
    if (!entry.isDirectory() || entry.isSymbolicLink() || !ATTEMPT_ID.test(entry.name)) continue;
    const directory = resolve(storage, entry.name);
    try {
      const info = lstatSync(directory);
      if (!info.isDirectory() || info.isSymbolicLink()) continue;
      const age = attemptAgeMs(directory, now);
      if (age === null || age < RETENTION_MS) continue;

      const progress = readJson(resolve(directory, "progress.json"));
      const finished = progress?.phase === "ended";
      if (!finished && hasLiveOwner(directory)) {
        deferredAttempts += 1;
        continue;
      }

      // This exclusive marker prevents a reporter from claiming an attempt
      // after cleanup has decided that its retention period has expired.
      const marker = resolve(directory, "cleanup.json");
      if (!existsSync(marker)) {
        writeNewFile(marker, { startedAt: new Date(now).toISOString() });
      }
      rmSync(directory, { recursive: true, force: false });
      deletedFiles += 1;
    } catch {
      failures.push("attempt-cleanup");
    }
  }

  return { deletedFiles, failures, truncated, deferredAttempts };
}
