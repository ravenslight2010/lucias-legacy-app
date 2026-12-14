import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import test from "node:test";
import { auditManifest, formatAudit, summarizeAudit, type RecoveryManifest } from "./recovery-audit.mts";

// Restored pass/missing/intentional-difference assertions from upstream V1,
// with explicit Node test registration and additional untrusted-path checks.
test("recovered audit distinguishes present, missing and intentional differences", async () => {
  const root = await mkdtemp(join(tmpdir(), "legacy-recovery-audit-"));
  const manifest: RecoveryManifest = { version: 1, entries: [{
    id: "fixture", feature: "Fixture feature", files: ["src/feature.ts"],
    wiring: [{ file: "src/routes.ts", contains: "feature" }],
    contracts: [{ file: "contracts/openapi.yaml", contains: "/feature" }],
    tests: [{ file: "src/feature.test.ts", contains: "feature" }],
  }] };
  try {
    for (const [name, text] of Object.entries({
      "src/feature.ts": "export const feature = true;",
      "src/routes.ts": "router.use(feature);",
      "contracts/openapi.yaml": " /feature:",
      "src/feature.test.ts": "describe('feature', () => {});",
    })) {
      await mkdir(join(root, name, ".."), { recursive: true });
      await writeFile(join(root, name), text);
    }
    let result = await auditManifest(root, manifest);
    assert.equal(result[0].status, "pass");
    assert.deepEqual(summarizeAudit(result), { pass: 1, missing: 0, intentionalDifference: 0 });
    assert.match(formatAudit(result), /PASS fixture/);
    await rm(join(root, "contracts/openapi.yaml"));
    result = await auditManifest(root, manifest);
    assert.equal(result[0].status, "missing");
    assert.match(result[0].missing[0], /contract/);
    assert.match(formatAudit(result), /MISSING fixture/);
    assert.equal(summarizeAudit(result).missing, 1);
    manifest.entries[0].intentionalDifference = "Current implementation deliberately uses another contract.";
    result = await auditManifest(root, manifest);
    assert.equal(result[0].status, "intentional-difference");
    assert.match(formatAudit(result), /DIFFERENT fixture/);
    assert.equal(summarizeAudit(result).missing, 0);
    assert.equal(summarizeAudit(result).intentionalDifference, 1);
    assert.equal(JSON.parse(formatAudit(result, true)).entries[0].status, "intentional-difference");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("recovered audit rejects duplicate ids and evidence outside the repository", async () => {
  const entry = { id: "fixture", feature: "Fixture", files: ["../outside"] };
  await assert.rejects(auditManifest(import.meta.dirname, { version: 1, entries: [entry] }), /inside the repository/);
  const local = { ...entry, files: ["no-such-file.ts"] };
  await assert.rejects(auditManifest(import.meta.dirname, { version: 1, entries: [local, local] }), /unique ids/);
});
