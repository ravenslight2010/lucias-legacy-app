import { appendFile, readFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import {
  browserShardDiscoveryEnvironment,
  renderSkippedReasonSummary,
  summarizeBrowserReport,
} from "./ci-browser-report.mjs";
import { ciShardArguments } from "./webkit-shard-selection.mjs";
import { chromiumShardArguments } from "./chromium-shard-selection.mjs";
import { playwrightCliInvocation } from "./playwright-cli.mjs";

const calculatorRoot = process.cwd();
const reportPath = resolve(
  calculatorRoot,
  process.env.PLAYWRIGHT_JSON_REPORT ?? "playwright-report/ci-results.json",
);
const isWebkit = process.env.CI_BROWSER_ENGINE === "webkit";
const engine = isWebkit
  ? "Playwright WebKit"
  : "Playwright Chromium";
const runner = `${process.env.RUNNER_OS ?? process.platform} (${process.env.ImageOS ?? "runner image unavailable"})`;
const shard = process.env.CI_BROWSER_SHARD ?? "unsharded";
const config = isWebkit
  ? "playwright.webkit-ci.config.ts"
  : "playwright.ci.config.ts";
const exactCacheHit = process.env.PLAYWRIGHT_CACHE_HIT === "true";
const matchedCacheKey = process.env.PLAYWRIGHT_CACHE_MATCHED_KEY ?? "";
const shardEnvironment = browserShardDiscoveryEnvironment(isWebkit);

function discoverAssignedCaseCount() {
  if (shard === "unsharded") return null;
  const selectionArgs = isWebkit
    ? ciShardArguments({ engine: "webkit", shard, calculatorRoot })
    : chromiumShardArguments({ shard, calculatorRoot, env: shardEnvironment });
  const invocation = playwrightCliInvocation(calculatorRoot, [
    // Discovery must never load the configured JSON/HTML reporters: doing so
    // replaces the actual failure evidence with a successful discovery report.
    "test", "--list", "--reporter=list", "--config", config, ...selectionArgs,
  ]);
  const result = spawnSync(
    invocation.command,
    invocation.args,
    {
      cwd: calculatorRoot,
      env: shardEnvironment,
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
    `### ${engine} browser shard ${shard} on ${runner}\n\n` +
    `- Result report: unavailable (${message})\n` +
    `- Browser setup cache: ${exactCacheHit ? "warm exact hit" : matchedCacheKey ? "compatible restore" : "cold cache"}\n`,
  );
  process.exit(1);
}

const assigned = discoverAssignedCaseCount();
if (assigned === null) throw new Error("Full-browser reporting requires an explicit shard.");
const summary = summarizeBrowserReport(report, assigned);
const cacheState = exactCacheHit
  ? "warm exact hit"
  : matchedCacheKey
    ? "compatible cache restore; Playwright verifies browser revisions"
    : "cold cache; Playwright installs browser revisions";

await appendSummary(
  `### ${engine} browser shard ${shard} on ${runner}\n\n` +
  `- Coverage: ${summary.attempted}/${assigned} assigned cases attempted (${summary.complete ? "complete" : "INCOMPLETE"})\n` +
  `- Reliability: ${summary.passed} passed, ${summary.flaky} flaky, ${summary.failed} failed, ${summary.skipped} skipped; ${summary.errors} runner errors\n` +
  renderSkippedReasonSummary(summary.skippedReasons) +
  `- Shard wall time: ${formatDuration(summary.wallDurationMs)}\n` +
  `- Sum of test-attempt time: ${formatDuration(summary.attemptDurationMs)}\n` +
  `- Browser setup cache: ${cacheState}\n`,
);
if (!summary.complete || summary.skipped > 0) process.exitCode = 1;
