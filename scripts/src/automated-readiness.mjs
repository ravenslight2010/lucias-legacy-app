import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

export const REQUIRED_GATES = [
  "workspace",
  "security",
  "browser",
  "api-load",
  "lockfile",
  "codegen",
  "pwa",
  "mobile",
  "codeql",
  "installer",
  "actionlint",
  "schema",
  "api-coverage",
];
const failureResults = new Set(["failure", "timed_out", "startup_failure"]);

export function evaluateReadiness(results) {
  if (!results || typeof results !== "object" || Array.isArray(results)) {
    throw new Error("Readiness results must be a job-result object.");
  }
  const gates = REQUIRED_GATES.map((name) => {
    const result = Object.hasOwn(results, name) ? results[name]?.result : undefined;
    return {
      name,
      result: result === "success" ? "PASS" : failureResults.has(result) ? "FAIL" : "BLOCKED",
    };
  });
  return {
    status: gates.some((gate) => gate.result === "FAIL") ? "FAIL"
      : gates.every((gate) => gate.result === "PASS") ? "PASS" : "BLOCKED",
    gates,
  };
}

export function renderReadiness(report) {
  return [
    `# Legacy automated readiness: ${report.status}`,
    "",
    "| Required gate | Result |",
    "| --- | --- |",
    ...report.gates.map((gate) => `| ${gate.name} | ${gate.result} |`),
    "",
    "Results apply only to this workflow's tested revision and run attempt.",
    "PASS means every required automated job and its required browser inventory passed; it is not production approval.",
    "Branded Google Chrome and native macOS Safari are reported separately from Playwright Chromium and WebKit.",
    "Native-device behavior is not claimed. Responsive mobile and PWA behavior uses browser/device emulation; physical Android/iOS behavior and native mobile apps are outside this web/PWA result.",
    "Private workbook corpus qualification remains outside automated coverage; regression cases use synthetic workbooks.",
    "Unexpected skipped cases fail the full Chromium and WebKit browser lanes.",
    "CI and browser summaries list skipped-test counts and reasons; missing test reports are unavailable, not passing evidence.",
    "",
  ].join("\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const report = evaluateReadiness(JSON.parse(process.env.READINESS_RESULTS ?? ""));
    const markdown = renderReadiness(report);
    console.log(markdown);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, markdown);
    process.exitCode = report.status === "PASS" ? 0 : 1;
  } catch {
    // Do not echo untrusted input, which can include arbitrary job outputs.
    console.error("Legacy automated readiness: BLOCKED (missing or invalid job results).");
    process.exitCode = 1;
  }
}
