import { test } from "node:test";
import assert from "node:assert/strict";
import { findCredentialPatterns } from "./check-tracked-secrets.mjs";

test("reports credential types and line numbers without retaining values", () => {
  const token = ["ghp", "_", "A".repeat(36)].join("");
  assert.deepEqual(findCredentialPatterns(`safe\n${token}\n`), [
    { rule: "GitHub token", line: 2 },
  ]);
  assert.equal(JSON.stringify(findCredentialPatterns(token)).includes(token), false);
});

test("detects private key headers and common provider key formats", () => {
  const samples = [
    ["-----BEGIN ", "PRIVATE KEY-----"].join(""),
    ["AKIA", "A".repeat(16)].join(""),
    ["AIza", "a".repeat(35)].join(""),
    ["sk_live_", "a".repeat(24)].join(""),
    ["xoxb-", "a".repeat(24)].join(""),
    ["github_pat_", "a".repeat(80)].join(""),
    ["sk-", "a".repeat(48)].join(""),
    ["postgresql://synthetic:", "a".repeat(48), "@localhost/test"].join(""),
  ];
  for (const sample of samples) assert.equal(findCredentialPatterns(sample).length, 1);
});

test("allows environment references and deliberately non-credential CI fixtures", () => {
  assert.deepEqual(findCredentialPatterns(
    "process.env.SESSION_SECRET\n${{ secrets.DEVICE_ENDPOINT }}\nci-disposable-staff-code",
  ), []);
});
