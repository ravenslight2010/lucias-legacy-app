import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const safeReportValue = (value) => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^[A-Za-z0-9@._/>+-]{1,240}$/.test(trimmed) ? trimmed : null;
};

function advisoryPaths(advisory) {
  const paths = [];
  for (const finding of Array.isArray(advisory.findings) ? advisory.findings : []) {
    if (Array.isArray(finding?.paths)) paths.push(...finding.paths);
  }
  if (Array.isArray(advisory.paths)) paths.push(...advisory.paths);
  if (Array.isArray(advisory.nodes)) paths.push(...advisory.nodes);
  return paths;
}

export function renderLowDependencyRiskSummary(report) {
  const affected = new Set();
  const addAdvisory = (key, advisory) => {
    if (!advisory || String(advisory.severity).toLowerCase() !== "low") return;
    const packageName = safeReportValue(advisory.module_name ?? advisory.name ?? key);
    if (!packageName) return;

    for (const rawPath of advisoryPaths(advisory)) {
      const dependencyPath = safeReportValue(rawPath);
      if (dependencyPath) affected.add(`${packageName}\t${dependencyPath}`);
    }
  };

  if (report?.advisories && typeof report.advisories === "object") {
    for (const [key, advisory] of Object.entries(report.advisories)) {
      addAdvisory(key, advisory);
    }
  }
  if (report?.vulnerabilities && typeof report.vulnerabilities === "object") {
    for (const [key, advisory] of Object.entries(report.vulnerabilities)) {
      addAdvisory(key, advisory);
    }
  }

  const entries = [...affected]
    .sort((left, right) => left.localeCompare(right))
    .map((entry) => {
      const [packageName, dependencyPath] = entry.split("\t");
      return `- \`${packageName}\` — \`${dependencyPath}\``;
    });

  return [
    "## Low-severity dependency advisories",
    "",
    ...(entries.length ? entries : ["No low-severity dependency advisories found."]),
    "",
  ].join("\n");
}

export function runDependencyAudit({
  env = process.env,
  spawn = spawnSync,
  write = (text) => process.stdout.write(text),
} = {}) {
  const result = spawn("pnpm", ["audit", "--json", "--audit-level=moderate"], {
    encoding: "utf8",
    maxBuffer: 10 * 1024 * 1024,
  });

  if (result.error || typeof result.stdout !== "string") {
    write("Dependency audit failed before it produced a report.\n");
    return 1;
  }

  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    write("Dependency audit returned an unreadable report; no summary was generated.\n");
    return 1;
  }

  const summary = renderLowDependencyRiskSummary(report);
  write(summary);
  if (env.GITHUB_STEP_SUMMARY) {
    appendFileSync(env.GITHUB_STEP_SUMMARY, `${summary}\n`);
  }
  return Number.isInteger(result.status) ? result.status : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = runDependencyAudit();
}
