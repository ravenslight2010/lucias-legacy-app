import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function collectSkipped(suites, parents = []) {
  const skipped = [];
  for (const suite of suites ?? []) {
    const ancestry = suite.title ? [...parents, suite.title] : parents;
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests ?? []) {
        const result = test.results?.at(-1);
        if (result?.status !== "skipped") continue;
        const title = [...ancestry, spec.title, test.title].filter(Boolean).join(" › ");
        const reasons = (test.annotations ?? [])
          .map((annotation) => annotation.description || annotation.type)
          .filter(Boolean);
        skipped.push(`- ${title || "Unnamed test"}: ${reasons.join("; ") || "no skip reason recorded"}`);
      }
    }
    skipped.push(...collectSkipped(suite.suites, ancestry));
  }
  return skipped;
}

export function renderPlaywrightMobileSummary(report, env = process.env) {
  const os = env.RUNNER_OS ?? "unknown OS";
  const image = env.ImageOS ?? "runner image unavailable";
  const heading = `## Playwright WebKit PWA emulation on ${os} (${image})`;
  const stats = report?.stats;
  const expected = Number(stats?.expected);
  const unexpected = Number(stats?.unexpected);
  const skipped = Number(stats?.skipped);
  const flaky = Number(stats?.flaky);
  const runnerErrors = Array.isArray(report?.errors) ? report.errors.length : null;
  const available = [expected, unexpected, skipped, flaky].every(Number.isFinite)
    && runnerErrors !== null
    && expected + unexpected + skipped + flaky > 0;

  if (!available) {
    return {
      complete: false,
      markdown: `${heading}\n\n- Result: **UNAVAILABLE** — Playwright did not produce usable results.\n`,
    };
  }

  const result = unexpected > 0 || runnerErrors > 0
    ? "FAIL"
    : skipped > 0 || flaky > 0
      ? "INCOMPLETE"
      : "PASS";
  const skippedCases = collectSkipped(report.suites);
  const runnerErrorLabel = `runner error${runnerErrors === 1 ? "" : "s"}`;
  return {
    complete: result === "PASS",
    markdown: [
      heading,
      "",
      `- Result: **${result}**`,
      `- Coverage: ${expected} passed, ${unexpected} failed, ${flaky} flaky, ${skipped} skipped, ${runnerErrors} ${runnerErrorLabel}`,
      "- Browser evidence: Playwright WebKit with mobile viewport/device emulation; not native Safari or iOS Safari",
      ...(skippedCases.length ? ["- Skipped cases:", ...skippedCases] : []),
      "",
    ].join("\n"),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let report;
  try {
    report = JSON.parse(readFileSync(process.argv[2] ?? "playwright-report/pwa-results.json", "utf8"));
  } catch {
    report = null;
  }
  const output = renderPlaywrightMobileSummary(report);
  console.log(output.markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${output.markdown}\n`);
  }
  if (!output.complete) process.exitCode = 1;
}
