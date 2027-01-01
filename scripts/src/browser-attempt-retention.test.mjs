import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  cleanupBrowserAttempts,
  writeBrowserAttemptOwner,
} from "./browser-attempt-retention.mjs";

const RETENTION_MS = 30 * 24 * 60 * 60 * 1_000;

function fixture(t) {
  const root = mkdtempSync(resolve(tmpdir(), "browser-attempt-retention-"));
  const storage = resolve(root, ".local", "browser-verification-attempts");
  mkdirSync(storage, { recursive: true, mode: 0o700 });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return { root, storage };
}

function createAttempt(storage, id, startedAt, phase = "ended") {
  const directory = resolve(storage, id);
  mkdirSync(directory, { mode: 0o700 });
  writeFileSync(
    resolve(directory, "start.json"),
    JSON.stringify({ schemaVersion: 1, attemptId: id, startedAt }),
  );
  writeFileSync(resolve(directory, "progress.json"), JSON.stringify({ phase }));
  return directory;
}

test("cleanup removes only expired terminal UUID attempts", (t) => {
  const { root, storage } = fixture(t);
  const now = Date.now();
  const expired = createAttempt(
    storage,
    "a7aa5b73-3c7c-452a-bdbf-1060aab12608",
    new Date(now - RETENTION_MS - 1).toISOString(),
  );
  const recent = createAttempt(
    storage,
    "a7aa5b73-3c7c-452a-bdbf-1060aab12609",
    new Date(now - RETENTION_MS + 1).toISOString(),
  );
  const unrelated = resolve(storage, "keep-this-directory");
  mkdirSync(unrelated);
  const unknown = resolve(storage, "a7aa5b73-3c7c-452a-bdbf-1060aab12610");
  mkdirSync(unknown);
  writeFileSync(resolve(unknown, "keep.json"), "{}");

  const result = cleanupBrowserAttempts({ root, now });

  assert.equal(result.deletedFiles, 1);
  assert.deepEqual(result.failures, []);
  assert.equal(result.truncated, false);
  assert.equal(result.deferredAttempts, 0);
  assert.equal(existsSync(expired), false);
  assert.equal(existsSync(recent), true);
  assert.equal(existsSync(unrelated), true);
  assert.equal(existsSync(unknown), true);
});

test("cleanup defers an expired unfinished attempt owned by a live process", (t) => {
  const { root, storage } = fixture(t);
  const now = Date.now();
  const directory = createAttempt(
    storage,
    "0a94f41e-9552-4c66-94b2-bdf7654a38be",
    new Date(now - RETENTION_MS - 1).toISOString(),
    "running",
  );
  writeBrowserAttemptOwner(directory);

  const deferred = cleanupBrowserAttempts({ root, now });
  assert.equal(deferred.deferredAttempts, 1);
  assert.equal(deferred.deletedFiles, 0);
  assert.equal(existsSync(directory), true);

  writeFileSync(resolve(directory, "progress.json"), JSON.stringify({ phase: "ended" }));
  const cleaned = cleanupBrowserAttempts({ root, now });
  assert.equal(cleaned.deletedFiles, 1);
  assert.equal(existsSync(directory), false);
});

test("owner markers are create-only and stored with restrictive permissions", (t) => {
  const { root, storage } = fixture(t);
  const directory = createAttempt(
    storage,
    "72c26180-e02a-4bf9-a0c2-4db1e937c31c",
    new Date().toISOString(),
  );
  writeBrowserAttemptOwner(directory);
  writeBrowserAttemptOwner(directory, true);

  assert.throws(() => writeBrowserAttemptOwner(directory), /EEXIST/);
  const owner = JSON.parse(readFileSync(resolve(directory, "startup-owner.json"), "utf8"));
  assert.equal(owner.pid, process.pid);
  if (process.platform !== "win32") {
    assert.equal(statSync(resolve(directory, "startup-owner.json")).mode & 0o777, 0o600);
  }
});

test("cleanup keeps an expired attempt with malformed owner metadata", (t) => {
  const { root, storage } = fixture(t);
  const directory = resolve(storage, "b7145ba4-0c97-47d6-82e5-1c535f2a0b8a");
  mkdirSync(directory, { mode: 0o700 });
  writeFileSync(
    resolve(directory, "start.json"),
    JSON.stringify({
      schemaVersion: 1,
      attemptId: "b7145ba4-0c97-47d6-82e5-1c535f2a0b8a",
      startedAt: new Date(Date.now() - RETENTION_MS - 1).toISOString(),
    }),
  );
  writeFileSync(resolve(directory, "progress.json"), "{");
  writeFileSync(resolve(directory, "startup-owner.json"), "{");

  const result = cleanupBrowserAttempts({ root, now: Date.now() + RETENTION_MS + 1 });

  assert.equal(result.deletedFiles, 0);
  assert.equal(result.deferredAttempts, 1);
  assert.equal(existsSync(directory), true);
  assert.deepEqual(result.failures, []);
});
