import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { root, inventoryPath } from "./v1-v2-test-inventory.mjs";
import { reviewPath, validateMissingReview, renderMissingReview } from "./v1-missing-test-review.mjs";
import { auditManifest, summarizeAudit } from "./recovery-audit.mts";

const read = filename => JSON.parse(readFileSync(path.join(root, filename), "utf8"));

test("all 43 original candidates have individual historical dispositions", () => {
  const review = validateMissingReview(read(reviewPath));
  const totals = {};
  for (const entry of review.entries) totals[entry.status] = (totals[entry.status] ?? 0) + 1;
  assert.deepEqual(totals, {
    "retired-v1-feature": 27,
    "different-source-lineage": 3,
    "restored-v1-tests": 3,
    "requires-omitted-tooling": 10,
  });
  const inventory = read(inventoryPath);
  for (const entry of review.entries) {
    const source = inventory.entries.find(candidate => candidate.source === entry.source);
    assert.equal(source?.status, entry.status);
    assert.equal(source?.reason, entry.reason);
  }
  assert.ok(!inventory.entries.some(entry => entry.status === "not-directly-transferable"));
  assert.equal(readFileSync(path.join(root, "docs/testing/v1-missing-test-review.md"), "utf8"), renderMissingReview(review));
});

test("individual review rejects omitted candidates and unsupported retirement claims", () => {
  for (const mutate of [
    data => data.entries.pop(),
    data => { data.entries[1] = data.entries[0]; },
    data => { data.entries.find(entry => entry.status === "retired-v1-feature").removalCommit = "unknown"; },
    data => { data.entries.find(entry => entry.status === "retired-v1-feature").baselineTestPresent = true; },
    data => { data.entries.find(entry => entry.status === "restored-v1-tests").evidence = []; },
  ]) {
    const data = read(reviewPath);
    mutate(data);
    assert.throws(() => validateMissingReview(data));
  }
});

test("the recovered manifest matches all reviewed candidates and keeps omissions visible", async () => {
  const review = validateMissingReview(read(reviewPath));
  const manifest = read("scripts/recovery-manifest.json");
  assert.equal(manifest.entries.length, 43);
  assert.deepEqual(manifest.entries.map(entry => entry.feature), review.entries.map(entry => entry.source));
  for (const [index, entry] of review.entries.entries()) {
    assert.deepEqual(manifest.entries[index].files,
      entry.status === "restored-v1-tests" ? entry.evidence : [entry.source]);
    assert.equal(Boolean(manifest.entries[index].intentionalDifference), entry.status !== "restored-v1-tests");
  }
  assert.deepEqual(summarizeAudit(await auditManifest(root, manifest)), {
    pass: 3, missing: 0, intentionalDifference: 40,
  });
});

test("automatic repository checks execute both recovered tool suites", () => {
  const pkg = read("package.json");
  assert.match(pkg.scripts["test:transfer-audit"], /check-model-version-bump\.test\.mjs/);
  assert.match(pkg.scripts["test:transfer-audit"], /recovery-audit\.test\.mts/);
  assert.match(pkg.scripts["test:transfer-audit"], /v1-missing-test-review\.test\.mjs/);
});
