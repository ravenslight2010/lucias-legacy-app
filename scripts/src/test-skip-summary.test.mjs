import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { renderSkipSummary, summarizeSkippedTests } from "./test-skip-summary.mjs";

test("Vitest summary counts skipped cases and names unavailable private fixtures", () => {
  const summary = summarizeSkippedTests({
    testResults: [{
      assertionResults: [
        {
          status: "skipped",
          fullName: "spec re-import requires private workbook fixture",
          title: "spec re-import",
          ancestorTitles: [],
        },
        { status: "passed", fullName: "available fixture", title: "available fixture" },
      ],
    }],
  }, "vitest");
  assert.deepEqual(summary, {
    count: 1,
    reasons: [["Private workbook/source-library fixtures are unavailable in this public archive.", 1]],
  });
});

test("Playwright summary retains skip annotations as reasons", () => {
  const summary = summarizeSkippedTests({
    suites: [{
      title: "mobile",
      specs: [{
        title: "physical device reconnect",
        tests: [{
          status: "skipped",
          annotations: [{ type: "skip", description: "requires a configured iOS device" }],
        }],
      }],
    }],
  }, "playwright");
  assert.deepEqual(summary, {
    count: 1,
    reasons: [["requires a configured iOS device", 1]],
  });
});

test("unannotated skips identify the affected case without inventing a reason", () => {
  const summary = summarizeSkippedTests({
    suites: [{
      specs: [{
        title: "mobile reconnect is limited to a real device",
        tests: [{ status: "skipped", annotations: [] }],
      }],
    }],
  }, "playwright");
  assert.deepEqual(summary.reasons, [[
    'No skip reason was recorded for "mobile reconnect is limited to a real device"; inspect its retained report.',
    1,
  ]]);
});

test("known omitted Docker/Caddy checks have a concrete skip reason", () => {
  const summary = summarizeSkippedTests({
    testResults: [{
      assertionResults: [{
        status: "skipped",
        fullName: "keeps the optional Docker/Caddy policy aligned with Express",
        title: "keeps the optional Docker/Caddy policy aligned with Express",
        ancestorTitles: [],
      }],
    }],
  }, "vitest");
  assert.deepEqual(summary.reasons, [
    ["Docker/Caddy configuration is omitted from this archive.", 1],
  ]);
});

test("missing reports remain unavailable rather than becoming zero skips", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "test-skip-summary-"));
  try {
    const missing = path.join(directory, "missing.json");
    const summary = await renderSkipSummary({
      label: "Browser tests",
      format: "playwright",
      reportPaths: [missing],
    });
    assert.match(summary, /unavailable for 1 missing or unreadable report/);
    assert.match(summary, /No test-run result was inferred from the missing reports/);
    assert.doesNotMatch(summary, /Skipped tests: 0/);

    const report = path.join(directory, "vitest.json");
    await writeFile(report, JSON.stringify({ testResults: [{ assertionResults: [] }] }));
    const available = await renderSkipSummary({
      label: "Workspace tests",
      format: "vitest",
      reportPaths: [report],
    });
    assert.match(available, /Skipped tests: 0/);
    assert.match(available, /no skipped tests were reported/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
