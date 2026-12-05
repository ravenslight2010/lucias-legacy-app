import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { forbiddenArtifact, redactCiOutput } from "./legacy-ci-guards.mjs";

test("retained workbook, dump, session, recording and generated artifacts are rejected", () => {
  for (const file of [
    "customer.xlsx", "private.xlsm", "archive.zip", "database.dump", "database.pgdump",
    "browser.har", "clip.mp4", ".env", ".env.production", "data/storage-state.json",
    "source-library/input.txt", "playwright-report/index.html", "test-results/failure.png",
    "generated-artifacts/log.txt", "test-results\\failure.png", "data/credentials.json",
  ]) assert.equal(forbiddenArtifact(file), true, file);
  for (const file of [
    ".env.example", "src/environment.ts", "scripts/legacy-ci-guards.test.mjs",
    "lib/db/migrations/0001_audit.sql", "e2e/visual-regression.spec.ts-snapshots/review.png",
  ]) assert.equal(forbiddenArtifact(file), false, file);
});

test("CI redaction removes synthetic runtime credentials while preserving useful failures", () => {
  const token = ["ghp", "_", "z".repeat(36)].join("");
  const input = `Error: expected 47 got 30; password=secret-fixture; rc_auth=abc.def.sig; Bearer aabbcc; ${token}; postgres://staff:fixture@db/test; ${"TestPass"}123!`;
  const safe = redactCiOutput(input, ["TestPass123!"]);
  for (const value of ["secret-fixture", "abc.def.sig", "aabbcc", token, "staff:fixture", "TestPass123!"]) {
    assert.equal(safe.includes(value), false);
  }
  assert.match(safe, /expected 47 got 30/);
  const unlabelled = randomBytes(24).toString("base64url");
  assert.equal(redactCiOutput(`failure: ${unlabelled}`).includes(unlabelled), false);
  assert.equal(redactCiOutput("tests 422; fail 0"), "tests 422; fail 0");
});

test("filtered CI output preserves exit status and sanitizes both stdout and stderr", () => {
  const cli = fileURLToPath(new URL("./legacy-ci-guards.mjs", import.meta.url));
  const child = spawnSync(process.execPath, [cli, "--", process.execPath, "-e",
    "console.log('password=stdout-fixture'); console.error('rc_auth=stderr-fixture'); process.exitCode=7;"],
  { encoding: "utf8" });
  assert.equal(child.status, 7);
  assert.doesNotMatch(child.stdout + child.stderr, /stdout-fixture|stderr-fixture/);
  assert.match(child.stdout, /redacted/);
});

test("filtered CI command failures and missing commands cannot become a pass", () => {
  const cli = fileURLToPath(new URL("./legacy-ci-guards.mjs", import.meta.url));
  for (const args of [["--"], ["--", "intentionally-nonexistent-ci-test-command"]]) {
    const child = spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
    assert.equal(child.status, 1);
  }
});
