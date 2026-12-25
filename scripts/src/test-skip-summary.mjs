import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);

export function skippedReason(test, format) {
  const title = format === "vitest"
    ? [test.fullName, ...(test.ancestorTitles ?? []), test.title].filter(Boolean).join(" ")
    : [test.title, ...(test.annotations ?? []).map((annotation) => annotation.description)]
      .filter(Boolean).join(" ");

  if (/private (?:source[- ]library )?(?:workbook|fixture)|requires private|Aldo workbook/i.test(title)) {
    return "Private workbook/source-library fixtures are unavailable in this public archive.";
  }
  if (/workbook audit|WORKBOOK_AUDIT/i.test(title)) {
    return "The opt-in workbook audit was not enabled.";
  }
  if (/Docker\/Caddy|Caddyfile|docker\/Caddyfile/i.test(title)) {
    return "Docker/Caddy configuration is omitted from this archive.";
  }

  if (format === "playwright") {
    const descriptions = (test.annotations ?? [])
      .filter((annotation) => annotation.type === "skip" && annotation.description)
      .map((annotation) => String(annotation.description).trim());
    if (descriptions.length) return descriptions.join("; ");
  }

  const caseName = format === "vitest"
    ? test.fullName ?? test.title ?? "unnamed test"
    : test.title ?? "unnamed test";
  const visibleName = String(caseName).replace(/\s+/g, " ").trim().slice(0, 180);
  return `No skip reason was recorded for "${visibleName}"; inspect its retained report.`;
}

export function summarizeSkippedTests(report, format) {
  if (format === "vitest") {
    const tests = (report.testResults ?? []).flatMap((file) => file.assertionResults ?? []);
    const skipped = tests.filter((test) => test.status === "skipped" || test.status === "pending");
    return { count: skipped.length, reasons: countReasons(skipped, format) };
  }
  if (format === "playwright") {
    const skipped = [];
    const visit = (suites = []) => {
      for (const suite of suites) {
        for (const spec of suite.specs ?? []) {
          for (const test of spec.tests ?? []) {
            if (test.status === "skipped" || test.expectedStatus === "skipped") {
              skipped.push({ ...test, title: spec.title });
            }
          }
        }
        visit(suite.suites);
      }
    };
    visit(report.suites);
    return { count: skipped.length, reasons: countReasons(skipped, format) };
  }
  throw new Error(`Unsupported test report format: ${format}`);
}

function countReasons(tests, format) {
  const counts = new Map();
  for (const test of tests) {
    const reason = skippedReason(test, format);
    counts.set(reason, (counts.get(reason) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([left], [right]) => left.localeCompare(right));
}

export async function renderSkipSummary({ label, format, reportPaths }) {
  const lines = [`### ${label}`, ""];
  let missing = 0;
  let total = 0;
  const reasons = new Map();
  for (const reportPath of reportPaths) {
    let report;
    try {
      report = JSON.parse(await readFile(reportPath, "utf8"));
    } catch {
      missing += 1;
      continue;
    }
    const summary = summarizeSkippedTests(report, format);
    total += summary.count;
    for (const [reason, count] of summary.reasons) {
      reasons.set(reason, (reasons.get(reason) ?? 0) + count);
    }
  }

  if (missing) {
    lines.push(`- Skipped-test count: unavailable for ${missing} missing or unreadable report${missing === 1 ? "" : "s"}.`);
  }
  if (reportPaths.length === 0) {
    lines.push("- Skipped-test count: unavailable; no report was configured.");
  } else if (missing === reportPaths.length) {
    lines.push("- No test-run result was inferred from the missing reports.");
  } else {
    lines.push(`- Skipped tests: ${total}.`);
    if (reasons.size === 0) {
      lines.push("- Reason: no skipped tests were reported.");
    } else {
      for (const [reason, count] of [...reasons.entries()].sort(([left], [right]) => left.localeCompare(right))) {
        lines.push(`- ${count} skipped: ${reason}`);
      }
    }
  }
  lines.push("- A skipped test is not passing evidence.", "");
  return lines.join("\n");
}

async function main(args) {
  const options = new Map();
  const reportPaths = [];
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--report") {
      const value = args[++index];
      if (!value) throw new Error("--report requires a file path.");
      reportPaths.push(path.resolve(value));
    } else if (argument.startsWith("--") && args[index + 1]) {
      options.set(argument.slice(2), args[++index]);
    } else {
      throw new Error(`Unexpected argument: ${argument}`);
    }
  }
  const label = options.get("label");
  const format = options.get("format");
  if (!label || !["vitest", "playwright"].includes(format)) {
    throw new Error("Usage: test-skip-summary.mjs --label LABEL --format vitest|playwright --report FILE...");
  }

  const markdown = await renderSkipSummary({ label, format, reportPaths });
  console.log(markdown);
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === scriptPath) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
