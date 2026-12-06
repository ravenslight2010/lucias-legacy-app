import { appendFile, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";

const calculatorRoot = process.cwd();
const reportPath = resolve(
  calculatorRoot,
  process.env.PLAYWRIGHT_JSON_REPORT ?? "playwright-report/ci/results.json",
);
const isWebkit = process.env.CI_BROWSER_ENGINE === "webkit";
const engine = isWebkit
  ? "Playwright WebKit"
  : "Chromium";
const shard = process.env.CI_BROWSER_SHARD ?? "unsharded";
const config = isWebkit
  ? "playwright.webkit-ci.config.ts"
  : "playwright.ci.config.ts";
const exactCacheHit = process.env.PLAYWRIGHT_CACHE_HIT === "true";
const matchedCacheKey = process.env.PLAYWRIGHT_CACHE_MATCHED_KEY ?? "";

function discoverAssignedCaseCount() {
  if (shard === "unsharded") return null;
  const result = spawnSync(
    resolve(calculatorRoot, "node_modules/.bin/playwright"),
    ["test", "--list", "--config", config, "--shard", shard],
    {
      cwd: calculatorRoot,
      env: {
        ...process.env,
        PWTEST_SHARD_WEIGHTS: process.env.PWTEST_SHARD_WEIGHTS ?? "19:3:14:14",
      },
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  if (result.error || result.status !== 0) {
    throw new Error(
      [result.error?.message, result.stdout, result.stderr].filter(Boolean).join("\n"),
    );
  }
  const count = result.stdout.split(/\r?\n/u)
    .filter((line) => /^\s+\[[^\]]+\] › .+\.spec\.ts:\d+:\d+ › .+$/u.test(line))
    .length;
  if (count === 0) throw new Error(`Playwright discovered no cases for shard ${shard}.`);
  return count;
}

function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.round(milliseconds / 1_000));
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}

function sumTestDurations(suites) {
  let total = 0;
  for (const suite of suites ?? []) {
    for (const test of suite.tests ?? []) {
      total += (test.results ?? []).reduce(
        (sum, result) => sum + (result.duration ?? 0),
        0,
      );
    }
    total += sumTestDurations(suite.suites);
  }
  return total;
}

function appendSummary(content) {
  const destination = process.env.GITHUB_STEP_SUMMARY;
  if (destination) return appendFile(destination, `${content}\n`);
  process.stdout.write(`${content}\n`);
}

let report;
try {
  report = JSON.parse(await readFile(reportPath, "utf8"));
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  await appendSummary(
    `### ${engine} browser shard ${shard}\n\n` +
    `- Result report: unavailable (${message})\n` +
    `- Browser setup cache: ${exactCacheHit ? "warm exact hit" : matchedCacheKey ? "compatible restore" : "cold cache"}\n`,
  );
  process.exit(0);
}

const stats = report.stats ?? {};
const passed = stats.expected ?? 0;
const failed = stats.unexpected ?? 0;
const flaky = stats.flaky ?? 0;
const skipped = stats.skipped ?? 0;
const completed = passed + failed + flaky + skipped;
const assigned = discoverAssignedCaseCount();
const totalDuration = stats.duration ?? 0;
const caseDuration = sumTestDurations(report.suites);
const cacheState = exactCacheHit
  ? "warm exact hit"
  : matchedCacheKey
    ? "compatible cache restore; Playwright verifies browser revisions"
    : "cold cache; Playwright installs browser revisions";

await appendSummary(
  `### ${engine} browser shard ${shard}\n\n` +
  `- Coverage: ${completed}${assigned === null ? "" : `/${assigned} assigned cases`}${assigned !== null && completed !== assigned ? " (INCOMPLETE)" : " (complete)"}\n` +
  `- Reliability: ${passed} passed, ${flaky} flaky, ${failed} failed, ${skipped} skipped\n` +
  `- Shard wall time: ${formatDuration(totalDuration)}\n` +
  `- Sum of test-attempt time: ${formatDuration(caseDuration)}\n` +
  `- Browser setup cache: ${cacheState}\n`,
);
