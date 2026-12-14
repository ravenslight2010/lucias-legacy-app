import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { inventoryPath, root, staticTitles, validate } from "./v1-v2-test-inventory.mjs";

const inventory = () => JSON.parse(readFileSync(path.join(root, inventoryPath), "utf8"));

test("the complete pinned V1/V2 inventory has no missing or stale executable evidence", () => {
  const data = validate(inventory());
  assert.equal(data.entries.filter(entry => entry.source.startsWith("v2/")).length, 65);
  assert.equal(data.entries.filter(entry => !entry.source.startsWith("v2/")).length, 456);
  assert.equal(data.entries.filter(entry => entry.status === "adapted-scenarios").length, 3);
});

test("inventory rejects missing, duplicate, unsafe and misidentified source records", () => {
  for (const mutate of [
    data => data.entries.pop(),
    data => { data.entries[1] = data.entries[0]; },
    data => { data.entries[0].source = "../outside.test.ts"; },
    data => { data.entries[0].sourceSha256 = "bad"; },
    data => { data.sourceRevision = "different"; },
    data => { data.entries[0].sourceUrl = "https://example.com/not-evidence"; },
    data => { data.entries[0].evidence = ["scripts/../outside.test.ts"]; },
    data => { const row = data.entries.find(entry => entry.status.startsWith("retained-")); row.evidence = []; },
  ]) {
    const data = inventory();
    mutate(data);
    assert.throws(() => validate(data));
  }
});

test("title comparison reads actual test calls, not comments or arbitrary strings", () => {
  assert.deepEqual(staticTitles(`
    // it("not a test", () => {});
    const text = 'test("not a call")';
    it("real", () => {});
    test.skip("explicit skip is still source inventory", () => {});
    it.each([1, 2])("dynamic declaration", () => {});
  `, "example.test.ts"), ["real", "explicit skip is still source inventory"]);
});

test("GitHub's repository checks keep the V1/V2 inventory executable", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  assert.match(pkg.scripts["test:transfer-audit"], /v1-v2-test-inventory\.test\.mjs/);
  assert.match(pkg.scripts.test, /test:transfer-audit/);
  const ci = readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8");
  assert.match(ci, /pnpm test/);
  assert.match(ci, /--filter "\.\/lib\/\*\*"/);
  assert.match(ci, /@workspace\/run-calculator exec vitest run/);
});
