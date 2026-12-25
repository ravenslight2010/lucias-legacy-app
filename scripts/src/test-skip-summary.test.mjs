import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  renderSkippedReasonSummary,
  summarizeBrowserReport,
} from "../../artifacts/run-calculator/scripts/ci-browser-report.mjs";
import {
  findUnreasonedOptionalSkips,
  renderSkipSummary,
  summarizeSkippedTests,
} from "./test-skip-summary.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const calculatorRoot = path.join(repositoryRoot, "artifacts/run-calculator");
const requireFromCalculator = createRequire(path.join(calculatorRoot, "package.json"));
const optionalTestRoots = [
  path.join(calculatorRoot, "src"),
  path.join(calculatorRoot, "e2e"),
  path.join(repositoryRoot, "artifacts/api-server"),
];

async function readTestSources(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) return readTestSources(entryPath);
    if (!entry.isFile() || !/\.(?:test|spec)\.(?:[cm]?[jt]sx?)$/.test(entry.name)) return [];
    return [{
      path: path.relative(repositoryRoot, entryPath),
      content: await readFile(entryPath, "utf8"),
    }];
  }));
  return nested.flat();
}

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
          annotations: [{
            type: "skip",
            description: '[skip condition: !["ios"].includes(device)] requires a configured iOS device',
          }],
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

test("report summaries use the stable reason marker in declared skip titles", () => {
  const marker = "[skip reason: Set WORKBOOK_AUDIT=1 to run this opt-in audit.]";
  const vitest = summarizeSkippedTests({
    testResults: [{
      assertionResults: [{
        status: "skipped",
        fullName: `workbook audit ${marker}`,
        title: `workbook audit ${marker}`,
      }],
    }],
  }, "vitest");
  assert.deepEqual(vitest.reasons, [["Set WORKBOOK_AUDIT=1 to run this opt-in audit.", 1]]);

  const playwright = summarizeSkippedTests({
    suites: [{
      specs: [{
        title: `focused test ${marker}`,
        tests: [{ status: "skipped", annotations: [] }],
      }],
    }],
  }, "playwright");
  assert.deepEqual(playwright.reasons, [["Set WORKBOOK_AUDIT=1 to run this opt-in audit.", 1]]);
});

test("optional test skip declarations require an explicit reason", () => {
  const violations = findUnreasonedOptionalSkips([
    {
      path: "missing-reasons.spec.ts",
      content: `
        test.skip(isUnavailable);
        it.skipIf(!fixtureExists)("fixture-dependent suite", () => {});
        test.skip("@focused-only declared skip", () => {});
      `,
    },
    {
      path: "reasoned-skips.spec.ts",
      content: `
        test.skip(isUnavailable, "[skip condition: isUnavailable] Requires the isolated browser runner.");
        it.skipIf(!fixtureExists)(
          "fixture-dependent suite [skip condition: !fixtureExists] [skip reason: Private fixtures are not included.]",
          () => {},
        );
        test.skip("@focused-only declared skip [skip reason: Run only when debugging this regression.]", () => {});
      `,
    },
  ]);
  assert.deepEqual(violations.map(({ method }) => method), ["skip", "skipIf", "skip"]);
});

test("optional skip conditions must still match their reportable explanations", () => {
  const originalSources = [
    {
      path: "conditional-vitest.test.ts",
      content: `
        it.skipIf(!fixtureExists)(
          "fixture-dependent suite [skip condition: !fixtureExists] [skip reason: Private fixtures are not included.]",
          () => {},
        );
      `,
    },
    {
      path: "conditional-playwright.spec.ts",
      content: `
        test.skip(!baseURL, "[skip condition: !baseURL] Requires the isolated browser runner.");
      `,
    },
  ];
  assert.deepEqual(findUnreasonedOptionalSkips(originalSources), []);

  const changedSources = originalSources.map((file) => ({
    ...file,
    content: file.content
      .replace("!fixtureExists", "!fixtureAvailable")
      .replace("!baseURL", "baseURL === undefined"),
  }));
  const violations = findUnreasonedOptionalSkips(changedSources);
  assert.equal(violations.length, 2);
  assert.match(violations[0].message, /does not match its current gate/);
  assert.match(violations[1].message, /does not match its current gate/);
});

test("every optional Vitest and Playwright skip has a stable reason", async () => {
  const files = (await Promise.all(optionalTestRoots.map(readTestSources))).flat();
  assert.deepEqual(findUnreasonedOptionalSkips(files), []);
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

test("real Vitest and Playwright reports retain declared and conditional skip reasons", async () => {
  const directory = await mkdtemp(path.join(calculatorRoot, ".test-skip-summary-"));
  const vitestDirectory = path.join(directory, "vitest");
  const playwrightDirectory = path.join(directory, "playwright");
  const vitestReportPath = path.join(vitestDirectory, "report.json");
  const playwrightReportPath = path.join(playwrightDirectory, "report.json");
  const vitestReason = "Set WORKBOOK_AUDIT=1 to run this opt-in audit.";
  const conditionalReason = "Requires the configured browser device.";
  const declarationReason = "Run only when debugging this regression.";

  function runCli(cliPath, args, env = process.env) {
    const result = spawnSync(process.execPath, [cliPath, ...args], {
      cwd: calculatorRoot,
      env,
      encoding: "utf8",
      timeout: 60_000,
      maxBuffer: 5 * 1024 * 1024,
    });
    assert.ifError(result.error);
    assert.equal(
      result.status,
      0,
      [result.stdout, result.stderr].filter(Boolean).join("\n"),
    );
  }

  try {
    await Promise.all([
      mkdir(vitestDirectory),
      mkdir(playwrightDirectory),
    ]);
    await writeFile(
      path.join(vitestDirectory, "declared-optional-skip.test.ts"),
      `import { test } from "vitest";\n` +
      `test.skipIf(true)("workbook audit [skip reason: ${vitestReason}]", () => {});\n`,
    );
    await writeFile(
      path.join(playwrightDirectory, "optional-skips.spec.mjs"),
      `import { test } from "@playwright/test";\n` +
      `test("conditional skip", async () => { test.skip(true, "${conditionalReason}"); });\n` +
      `test.skip("declaration-level skip [skip reason: ${declarationReason}]", () => {});\n`,
    );
    const playwrightConfigPath = path.join(playwrightDirectory, "playwright.config.mjs");
    await writeFile(
      playwrightConfigPath,
      `export default ${JSON.stringify({
        testDir: playwrightDirectory,
        reporter: [["json", { outputFile: playwrightReportPath }]],
        workers: 1,
      })};\n`,
    );

    const vitestPackagePath = requireFromCalculator.resolve("vitest/package.json");
    const vitestPackage = JSON.parse(await readFile(vitestPackagePath, "utf8"));
    const vitestCliPath = path.resolve(path.dirname(vitestPackagePath), vitestPackage.bin.vitest);
    runCli(vitestCliPath, [
      "run",
      "--root",
      vitestDirectory,
      "--reporter=json",
      `--outputFile=${vitestReportPath}`,
      path.join(vitestDirectory, "declared-optional-skip.test.ts"),
    ]);

    runCli(requireFromCalculator.resolve("@playwright/test/cli"), [
      "test",
      "--config",
      playwrightConfigPath,
      path.join(playwrightDirectory, "optional-skips.spec.mjs"),
    ]);

    const vitestSummary = await renderSkipSummary({
      label: "Workspace tests",
      format: "vitest",
      reportPaths: [vitestReportPath],
    });
    assert.ok(vitestSummary.includes(vitestReason));

    const playwrightReport = JSON.parse(await readFile(playwrightReportPath, "utf8"));
    const browserSummary = summarizeBrowserReport(playwrightReport, 2);
    assert.equal(browserSummary.skipped, 2);
    assert.equal(browserSummary.complete, false);
    assert.deepEqual(browserSummary.skippedReasons, [
      [conditionalReason, 1],
      [declarationReason, 1],
    ]);
    const browserSkipSummary = renderSkippedReasonSummary(browserSummary.skippedReasons);
    assert.ok(browserSkipSummary.includes(conditionalReason));
    assert.ok(browserSkipSummary.includes(declarationReason));
    assert.equal(
      renderSkippedReasonSummary([]),
      "- Skipped-test reason: no skipped cases were reported.\n",
    );

    const playwrightSummary = await renderSkipSummary({
      label: "Playwright tests",
      format: "playwright",
      reportPaths: [playwrightReportPath],
    });
    assert.ok(playwrightSummary.includes(conditionalReason));
    assert.ok(playwrightSummary.includes(declarationReason));

    const githubSummaryPath = path.join(directory, "github-summary.md");
    const summaryCliPath = path.join(repositoryRoot, "scripts/src/test-skip-summary.mjs");
    await writeFile(githubSummaryPath, "");
    runCli(summaryCliPath, [
      "--label",
      "Vitest runner tests",
      "--format",
      "vitest",
      "--report",
      vitestReportPath,
    ], { ...process.env, GITHUB_STEP_SUMMARY: githubSummaryPath });
    runCli(summaryCliPath, [
      "--label",
      "Playwright runner tests",
      "--format",
      "playwright",
      "--report",
      playwrightReportPath,
    ], { ...process.env, GITHUB_STEP_SUMMARY: githubSummaryPath });
    const githubSummary = await readFile(githubSummaryPath, "utf8");
    assert.ok(githubSummary.includes(vitestReason));
    assert.ok(githubSummary.includes(conditionalReason));
    assert.ok(githubSummary.includes(declarationReason));
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
