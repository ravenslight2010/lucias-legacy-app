// Playwright JSON nests cases under suites -> specs -> tests, not suite.tests.
// Keep this parser independent of the runner so interrupted/failed reports can
// be tested without launching a browser or touching disposable database state.
import { chromiumShardDiscoveryEnvironment } from "./chromium-shard-selection.mjs";
import { skippedReason } from "../../../scripts/src/test-skip-summary.mjs";

export function readCaseResults(suites) {
  return (suites ?? []).flatMap((suite) => [
    ...(suite.specs ?? []).flatMap((spec) =>
      (spec.tests ?? []).map((test) => ({ spec, test }))),
    ...readCaseResults(suite.suites),
  ]);
}

export function summarizeBrowserReport(report, assigned) {
  const cases = readCaseResults(report.suites);
  const attempted = cases.filter(({ test }) =>
    (test.results ?? []).some((result) =>
      ["passed", "failed", "timedOut", "interrupted"].includes(result.status)));
  const skipped = cases.filter(({ test }) => test.status === "skipped").length;
  const skippedReasons = new Map();
  for (const { spec, test } of cases) {
    if (test.status !== "skipped") continue;
    const reason = skippedReason({
      ...test,
      title: spec.title,
      annotations: test.annotations ?? spec.annotations ?? [],
    }, "playwright");
    skippedReasons.set(reason, (skippedReasons.get(reason) ?? 0) + 1);
  }
  const passed = cases.filter(({ test }) => test.status === "expected").length;
  const failed = cases.filter(({ test }) => test.status === "unexpected").length;
  const flaky = cases.filter(({ test }) => test.status === "flaky").length;
  return {
    assigned,
    reported: cases.length,
    attempted: attempted.length,
    passed,
    failed,
    flaky,
    skipped,
    skippedReasons: [...skippedReasons.entries()].sort(([left], [right]) => left.localeCompare(right)),
    errors: (report.errors ?? []).length,
    complete: cases.length === assigned && attempted.length === assigned &&
      skipped === 0 && (report.errors ?? []).length === 0,
    wallDurationMs: report.stats?.duration ?? 0,
    attemptDurationMs: cases.reduce((sum, { test }) =>
      sum + (test.results ?? []).reduce((total, result) =>
        total + (result.duration ?? 0), 0), 0),
  };
}

export function renderSkippedReasonSummary(skippedReasons) {
  return skippedReasons.length
    ? skippedReasons.map(([reason, count]) => `- ${count} skipped: ${reason}\n`).join("")
    : "- Skipped-test reason: no skipped cases were reported.\n";
}

export function browserShardDiscoveryEnvironment(isWebkit, environment = process.env) {
  return isWebkit
    ? { ...environment }
    : chromiumShardDiscoveryEnvironment(environment);
}
