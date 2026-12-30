import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function render(reportPath, evidenceDirectory, env = process.env) {
  const heading = `## Branded Google Chrome on ${env.RUNNER_OS ?? "unknown OS"} (${env.ImageOS ?? "runner image unavailable"})`;
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch {
    return {
      complete: false,
      markdown: `${heading}\n\n- Result: **UNAVAILABLE** — Playwright JSON results were not produced.\n`,
    };
  }

  let evidence = [];
  try {
    evidence = readdirSync(evidenceDirectory)
      .filter((name) => name.endsWith(".json"))
      .map((name) => JSON.parse(readFileSync(path.join(evidenceDirectory, name), "utf8")));
  } catch {
    evidence = [];
  }
  const stats = report.stats ?? {};
  const expected = Number(stats.expected ?? 0);
  const unexpected = Number(stats.unexpected ?? 0);
  const skipped = Number(stats.skipped ?? 0);
  const flaky = Number(stats.flaky ?? 0);
  const runnerErrors = Array.isArray(report.errors) ? report.errors.length : null;
  const evidenceAvailable = evidence.length > 0;
  const runtimeValid = evidenceAvailable && evidence.every((item) =>
    item.browser === "Google Chrome"
      && item.channel === "chrome"
      && /^\d+(?:\.\d+)+$/.test(String(item.version))
      && /Chrome\//.test(String(item.userAgent))
      && item.vendor === "Google Inc."
      && item.appRootRendered === true,
  );
  const available = expected > 0 && runnerErrors !== null && evidenceAvailable;
  const complete = available && unexpected === 0 && skipped === 0
    && runnerErrors === 0 && runtimeValid;
  const result = !available ? "UNAVAILABLE" : complete ? "PASS" : "FAIL";
  const versions = [...new Set(evidence.map((item) => String(item.version)))];
  const runnerErrorCount = runnerErrors ?? "unknown";
  const runnerErrorLabel = `runner error${runnerErrors === 1 ? "" : "s"}`;
  return {
    complete,
    markdown: [
      heading,
      "",
      `- Result: **${result}**`,
      `- Browser: Google Chrome Stable${versions.length ? ` ${versions.join(", ")}` : " (version unavailable)"}`,
      `- Evidence: ${expected} passed, ${unexpected} failed, ${flaky} flaky, ${skipped} skipped, ${runnerErrorCount} ${runnerErrorLabel}`,
      `- Runtime identity: ${runtimeValid ? "verified as branded Google Chrome" : evidenceAvailable ? "invalid branded Chrome evidence" : "UNAVAILABLE"}`,
      "- Coverage type: Chromium-based browser automation using the branded Chrome channel; distinct from Playwright's bundled Chromium",
      "",
    ].join("\n"),
  };
}

export { render as renderBrandedChromeSummary };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const reportPath = process.argv[2] ?? "artifacts/run-calculator/playwright-report/google-chrome-results.json";
  const evidenceDirectory = process.argv[3] ?? "generated-artifacts/browser/google-chrome";
  const output = render(reportPath, evidenceDirectory);
  console.log(output.markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${output.markdown}\n`);
  }
  if (!output.complete) process.exitCode = 1;
}
