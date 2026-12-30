import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { evaluateReadiness, renderReadiness, REQUIRED_GATES } from "./automated-readiness.mjs";

const green = () => Object.fromEntries(REQUIRED_GATES.map((name) => [name, { result: "success" }]));

test("every required job must succeed", () => {
  assert.equal(evaluateReadiness(green()).status, "PASS");
  for (const name of REQUIRED_GATES) {
    for (const result of ["failure", "timed_out", "startup_failure"]) {
      assert.equal(evaluateReadiness({ ...green(), [name]: { result } }).status, "FAIL");
    }
    for (const result of ["skipped", "cancelled", "pending", "", null, undefined, "neutral"]) {
      assert.equal(evaluateReadiness({ ...green(), [name]: { result } }).status, "BLOCKED");
    }
    const missing = green();
    delete missing[name];
    assert.equal(evaluateReadiness(missing).status, "BLOCKED");
  }
});

test("invalid shapes fail closed and failures take precedence over blocked jobs", () => {
  for (const input of [null, undefined, "", [], true, 0]) {
    assert.throws(() => evaluateReadiness(input));
  }
  assert.equal(evaluateReadiness({}).status, "BLOCKED");
  assert.equal(evaluateReadiness({ ...green(), security: { result: "failure" }, browser: {} }).status, "FAIL");
  assert.equal(evaluateReadiness(Object.create(green())).status, "BLOCKED");
});

test("report labels limits and never prints arbitrary result payloads", () => {
  const result = evaluateReadiness({ ...green(), unexpected: { output: "sensitive-fixture-value" } });
  const markdown = renderReadiness(result);
  assert.match(markdown, /Legacy automated readiness: PASS/);
  assert.match(markdown, /not production approval/);
  assert.match(markdown, /Native-device behavior is not claimed/);
  assert.match(markdown, /Branded Google Chrome and native macOS Safari are reported separately/);
  assert.match(markdown, /browser\/device emulation/);
  assert.match(markdown, /physical Android\/iOS behavior and native mobile apps are outside/);
  assert.match(markdown, /Private workbook corpus qualification remains outside automated coverage/);
  assert.match(markdown, /Unexpected skipped cases fail the full Chromium and WebKit browser lanes/);
  assert.match(markdown, /CI and browser summaries list skipped-test counts and reasons; missing test reports are unavailable, not passing evidence/);
  assert.doesNotMatch(markdown, /sensitive-fixture-value/);
});

test("the CLI succeeds only for green input and rejects malformed input without echoing it", () => {
  for (const [input, status] of [[JSON.stringify(green()), 0], ["{}", 1], ["not-json-sensitive", 1]]) {
    const child = spawnSync(process.execPath, [fileURLToPath(new URL("./automated-readiness.mjs", import.meta.url))], {
      env: { ...process.env, READINESS_RESULTS: input, GITHUB_STEP_SUMMARY: "" },
      encoding: "utf8",
    });
    assert.equal(child.status, status);
    assert.doesNotMatch(child.stderr, /not-json-sensitive/);
  }
});
