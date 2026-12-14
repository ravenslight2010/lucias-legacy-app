import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { declarations, renderAudit, validateAudit } from "./earlier-transfer-audit.mjs";

const audit = () => JSON.parse(readFileSync(new URL(
  "../../docs/testing/earlier-transfer-audit.json", import.meta.url), "utf8"));

test("every earlier declaration has a source pin, reviewed disposition and live executable evidence", () => {
  const captured = audit();
  assert.equal(captured.declarationCount, 82, "Do not silently change the pinned source boundary");
  assert.equal(validateAudit(captured), true);
  assert.equal(readFileSync(new URL("../../docs/testing/earlier-transfer-audit.md", import.meta.url), "utf8"),
    renderAudit(captured), "Regenerate the human-readable report from its reviewed JSON");
});

test("duplicate, omitted-count, unknown-status and stale evidence mutations fail closed", () => {
  for (const mutate of [
    (value) => value.entries.push(value.entries[0]),
    (value) => value.declarationCount--,
    (value) => { value.entries[0].status = "looks-good"; },
    (value) => { value.entries.find((entry) => entry.evidence.length).evidence[0].title = "not a real executable test"; },
    (value) => { value.entries.find((entry) => entry.evidence.length).evidence[0].path = "../outside.test.mjs"; },
    (value) => { value.entries[0].fileSha256 = "invented"; },
    (value) => { value.after = "moving-main"; },
  ]) {
    const value = audit();
    mutate(value);
    assert.throws(() => validateAudit(value));
  }
});

test("declaration indexing does not turn regex calls or comments into test coverage", () => {
  const found = declarations("synthetic.test.ts", [
    "// test('comment is not executable', () => {});",
    "const value = /expression/.test('not a case');",
    "test('A real test title', () => {});",
    "it(`Dynamic ${kind} declaration`, () => {});",
  ].join("\n"));
  assert.deepEqual(found.map((entry) => entry.title), ["A real test title", "`Dynamic ${kind} declaration`"]);
});
