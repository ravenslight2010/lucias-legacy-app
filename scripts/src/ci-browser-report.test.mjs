import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  browserShardDiscoveryEnvironment,
  summarizeBrowserReport,
} from "../../artifacts/run-calculator/scripts/ci-browser-report.mjs";
import {
  buildChromiumShardLists,
  chromiumShardDiscoveryEnvironment,
  reviewedChromiumIdentities,
} from "../../artifacts/run-calculator/scripts/chromium-shard-selection.mjs";
import {
  balanceWebkitCases, reviewedBrowserIdentities, WEBKIT_CALIBRATION_STRATEGY,
} from "../../artifacts/run-calculator/scripts/webkit-shard-calibration.mjs";

const result = (status, attempts) => ({
  tests: [{ status, results: attempts.map(([status, duration]) => ({ status, duration })) }],
});

test("JSON summary reads nested Playwright specs and includes all retry time", () => {
  const report = {
    stats: { duration: 9000 },
    suites: [{
      specs: [result("expected", [["passed", 1000]])],
      suites: [{ specs: [result("flaky", [["failed", 2000], ["passed", 3000]])] }],
    }],
    errors: [],
  };
  assert.deepEqual(summarizeBrowserReport(report, 2), {
    assigned: 2, reported: 2, attempted: 2, passed: 1, failed: 0, flaky: 1,
    skipped: 0, skippedReasons: [], errors: 0, complete: true,
    wallDurationMs: 9000, attemptDurationMs: 6000,
  });
});

test("skipped and never-started cases do not count as attempted coverage", () => {
  const report = { suites: [{ specs: [
    result("expected", [["passed", 1000]]),
    result("skipped", [["skipped", 0]]),
    result("skipped", []),
  ] }] };
  const summary = summarizeBrowserReport(report, 3);
  assert.equal(summary.reported, 3);
  assert.equal(summary.attempted, 1);
  assert.equal(summary.skipped, 2);
  assert.equal(summary.skippedReasons.length, 1);
  assert.match(summary.skippedReasons[0][0], /No skip reason was recorded/);
  assert.equal(summary.complete, false);
});

test("failed and interrupted attempts are retained but runner errors prevent completion", () => {
  const report = {
    suites: [{ specs: [
      result("unexpected", [["timedOut", 60000]]),
      result("skipped", [["interrupted", 500]]),
    ] }],
    errors: [{ message: "worker stopped" }],
  };
  const summary = summarizeBrowserReport(report, 2);
  assert.equal(summary.attempted, 2);
  assert.equal(summary.failed, 1);
  assert.equal(summary.attemptDurationMs, 60500);
  assert.equal(summary.complete, false);
});

test("empty and partial reports fail coverage even when stats claim success", () => {
  assert.equal(summarizeBrowserReport({ stats: { expected: 248 } }, 248).complete, false);
  assert.equal(summarizeBrowserReport({
    suites: [{ specs: [result("expected", [["passed", 1]])] }],
  }, 2).complete, false);
});

test("WebKit discovery keeps its native shard split while Chromium receives weighted selection", () => {
  const base = { PATH: "/test/bin" };
  assert.deepEqual(browserShardDiscoveryEnvironment(true, base), base);
  assert.deepEqual(browserShardDiscoveryEnvironment(true, {
    ...base, PWTEST_SHARD_WEIGHTS: "2:1",
  }), { ...base, PWTEST_SHARD_WEIGHTS: "2:1" });
  assert.deepEqual(browserShardDiscoveryEnvironment(false, base), {
    ...base, PWTEST_SHARD_WEIGHTS: "19:3:14:14",
  });
  assert.deepEqual(chromiumShardDiscoveryEnvironment(base), {
    ...base, PWTEST_SHARD_WEIGHTS: "19:3:14:14",
  });
  assert.deepEqual(chromiumShardDiscoveryEnvironment({
    ...base, PWTEST_SHARD_WEIGHTS: "2:1",
  }), { ...base, PWTEST_SHARD_WEIGHTS: "2:1" });
});

test("Chromium shard generation and reporting share the same default weights", () => {
  const temporaryRoot = mkdtempSync(resolve(tmpdir(), "chromium-shard-weights-"));
  try {
    const calculatorRoot = resolve(temporaryRoot, "artifacts/run-calculator");
    const contractPath = resolve(
      calculatorRoot,
      "../../scripts/src/full-browser-case-contract.mts",
    );
    mkdirSync(resolve(contractPath, ".."), { recursive: true });
    writeFileSync(
      contractPath,
      readFileSync(new URL("./full-browser-case-contract.mts", import.meta.url), "utf8"),
    );
    mkdirSync(resolve(calculatorRoot, "node_modules/.bin"), { recursive: true });
    const capturePath = resolve(temporaryRoot, "weights.txt");
    const identities = reviewedChromiumIdentities();
    const playwrightPath = resolve(calculatorRoot, "node_modules/.bin/playwright");
    writeFileSync(playwrightPath, `#!/usr/bin/env node
const fs = require("node:fs");
const identities = JSON.parse(process.env.MOCK_IDENTITIES);
fs.appendFileSync(process.env.MOCK_WEIGHT_CAPTURE, process.env.PWTEST_SHARD_WEIGHTS + "\\n");
const shard = process.argv[process.argv.indexOf("--shard") + 1];
const [number, count] = shard.split("/").map(Number);
for (const [index, identity] of identities.entries()) {
  if (index % count !== number - 1) continue;
  const [testPath, title] = identity.split(" :: ");
  console.log("  [chromium] › " + testPath.slice("artifacts/run-calculator/e2e/".length) + ":1:1 › " + title);
}
`, { mode: 0o755 });

    buildChromiumShardLists({
      calculatorRoot,
      allTests: identities,
      env: {
        PATH: process.env.PATH,
        MOCK_IDENTITIES: JSON.stringify(identities),
        MOCK_WEIGHT_CAPTURE: capturePath,
      },
    });
    assert.deepEqual(
      readFileSync(capturePath, "utf8").trim().split(/\r?\n/u),
      Array(4).fill("19:3:14:14"),
    );
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("summary discovers assignments without replacing result files or omitting timings", () => {
  const cwd = mkdtempSync(resolve(tmpdir(), "ci-browser-report-"));
  try {
    mkdirSync(resolve(cwd, "node_modules/.bin"), { recursive: true });
    writeFileSync(resolve(cwd, "node_modules/.bin/playwright"), `#!/usr/bin/env node
if (!process.argv.includes("--reporter=list")) process.exit(10);
console.log("  [webkit] › example.spec.ts:1:1 › example");
`, { mode: 0o755 });
    mkdirSync(resolve(cwd, "playwright-report"));
    const report = JSON.stringify({
      stats: { duration: 2500 },
      suites: [{ specs: [result("expected", [["passed", 1500]])] }],
    });
    const reportPath = resolve(cwd, "playwright-report/ci-results.json");
    writeFileSync(reportPath, report);
    const script = fileURLToPath(new URL(
      "../../artifacts/run-calculator/scripts/report-ci-browser-results.mjs", import.meta.url,
    ));
    const run = spawnSync(process.execPath, [script], {
      cwd,
      env: { PATH: process.env.PATH, CI_BROWSER_ENGINE: "webkit", CI_BROWSER_SHARD: "1/4" },
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /Coverage: 1\/1 assigned cases attempted \(complete\)/);
    assert.match(run.stdout, /Skipped-test reason: no skipped cases were reported/);
    assert.match(run.stdout, /Sum of test-attempt time: 0m 02s/);
    assert.match(run.stdout, /cold cache/);
    assert.equal(readFileSync(reportPath, "utf8"), report);
    const skippedReport = JSON.stringify({
      stats: { duration: 2500 },
      suites: [{ specs: [result("skipped", [["skipped", 0]])] }],
    });
    writeFileSync(reportPath, skippedReport);
    const skipped = spawnSync(process.execPath, [script], {
      cwd,
      env: { PATH: process.env.PATH, CI_BROWSER_ENGINE: "webkit", CI_BROWSER_SHARD: "1/4" },
      encoding: "utf8",
    });
    assert.equal(skipped.status, 1);
    assert.match(skipped.stdout, /1 skipped/);
    assert.match(skipped.stdout, /Coverage: 0\/1 assigned cases attempted \(INCOMPLETE\)/);
    rmSync(reportPath);
    const missing = spawnSync(process.execPath, [script], {
      cwd, env: { PATH: process.env.PATH, CI_BROWSER_ENGINE: "webkit", CI_BROWSER_SHARD: "1/4" },
      encoding: "utf8",
    });
    assert.equal(missing.status, 1);
    assert.match(missing.stdout, /Result report: unavailable/);
    mkdirSync(resolve(cwd, "scripts"));
    mkdirSync(resolve(cwd, "node_modules/@playwright/test"), { recursive: true });
    const expected = reviewedBrowserIdentities();
    const shards = balanceWebkitCases(expected.map((identity, index) => ({
      identity, durationMs: index + 1, // Synthetic, never CI duration evidence.
    })), expected);
    writeFileSync(resolve(cwd, "scripts/webkit-shards.json"), JSON.stringify({
      schemaVersion: 1, engine: "webkit", playwrightVersion: "1.65.2",
      runner: { image: "ubuntu-24.04", architecture: "x64", nodeMajor: 26, workers: 1 },
      sourceRun: "https://github.com/example/example/actions/runs/123",
      sourceRevision: "a".repeat(40), strategy: WEBKIT_CALIBRATION_STRATEGY, shards,
    }));
    writeFileSync(resolve(cwd, "node_modules/@playwright/test/package.json"),
      JSON.stringify({ version: "1.65.2" }));
    writeFileSync(resolve(cwd, "node_modules/.bin/playwright"), `#!/usr/bin/env node
const fs = require("node:fs");
if (!process.argv.includes("--reporter=list") || process.argv.includes("--shard")) process.exit(10);
const list = process.argv[process.argv.indexOf("--test-list") + 1];
for (const line of fs.readFileSync(list, "utf8").trim().split("\\n"))
  console.log("  [webkit] › " + line.replace(" › ", ":1:1 › "));
`);
    const measuredReport = JSON.stringify({
      suites: [{ specs: shards[0].cases.map(() => result("expected", [["passed", 1]])) }],
    });
    writeFileSync(reportPath, measuredReport);
    const measured = spawnSync(process.execPath, [script], {
      cwd,
      env: {
        PATH: process.env.PATH, CI_BROWSER_ENGINE: "webkit",
        CI_BROWSER_SHARD: "1/4", CI_WEBKIT_SHARD_STRATEGY: "measured",
      },
      encoding: "utf8",
    });
    assert.equal(measured.status, 0, measured.stderr);
    assert.ok(measured.stdout.includes(
      `Coverage: ${shards[0].cases.length}/${shards[0].cases.length} assigned cases attempted (complete)`));
    assert.equal(readFileSync(reportPath, "utf8"), measuredReport);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
