import { appendFile, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);

export function skippedReason(test, format) {
  const title = format === "vitest"
    ? [test.fullName, ...(test.ancestorTitles ?? []), test.title].filter(Boolean).join(" ")
    : [test.title, ...(test.annotations ?? []).map((annotation) => annotation.description)]
      .filter(Boolean).join(" ");

  if (format === "playwright") {
    const descriptions = (test.annotations ?? [])
      .filter((annotation) => annotation.type === "skip" && annotation.description)
      .map((annotation) => reportablePlaywrightReason(String(annotation.description)));
    if (descriptions.length) return descriptions.join("; ");
  }

  const declaredReason = title.match(/\[skip reason:\s*([^\]]+)\]/i)?.[1]?.trim();
  if (declaredReason) return declaredReason;

  if (/private (?:source[- ]library )?(?:workbook|fixture)|requires private|Aldo workbook/i.test(title)) {
    return "Private workbook/source-library fixtures are unavailable in this public archive.";
  }
  if (/workbook audit|WORKBOOK_AUDIT/i.test(title)) {
    return "The opt-in workbook audit was not enabled.";
  }
  if (/Docker\/Caddy|Caddyfile|docker\/Caddyfile/i.test(title)) {
    return "Docker/Caddy configuration is omitted from this archive.";
  }

  const caseName = format === "vitest"
    ? test.fullName ?? test.title ?? "unnamed test"
    : test.title ?? "unnamed test";
  const visibleName = String(caseName).replace(/\s+/g, " ").trim().slice(0, 180);
  return `No skip reason was recorded for "${visibleName}"; inspect its retained report.`;
}

const OPTIONAL_SKIP_METHODS = new Set(["skip", "skipIf", "skipUnless", "fixme"]);
const SKIP_REASON_MARKER = /\[skip reason:\s*([^\]]+)\]/i;
const SKIP_CONDITION_MARKER = "[skip condition:";

function conditionMarker(value) {
  const lowerValue = value.toLowerCase();
  const markerStart = lowerValue.indexOf(SKIP_CONDITION_MARKER);
  if (markerStart === -1) return undefined;
  const contentStart = markerStart + SKIP_CONDITION_MARKER.length;
  let nestedBrackets = 0;
  for (let index = contentStart; index < value.length; index += 1) {
    if (value[index] === "[") nestedBrackets += 1;
    else if (value[index] === "]") {
      if (nestedBrackets === 0) {
        return {
          start: markerStart,
          end: index + 1,
          value: value.slice(contentStart, index).trim(),
        };
      }
      nestedBrackets -= 1;
    }
  }
  return undefined;
}

function extractConditionMarker(value) {
  return conditionMarker(value)?.value ?? "";
}

function normalizeExpression(source) {
  return tokenizeSource(source)
    .map((token) => token.kind === "string" ? JSON.stringify(token.value) : token.value)
    .join("");
}

function reportablePlaywrightReason(description) {
  const declaredReason = description.match(SKIP_REASON_MARKER)?.[1]?.trim();
  if (declaredReason) return declaredReason;
  const marker = conditionMarker(description);
  return marker
    ? `${description.slice(0, marker.start)}${description.slice(marker.end)}`.trim()
    : description.trim();
}

function tokenizeSource(source) {
  const tokens = [];
  for (let index = 0; index < source.length;) {
    const char = source[index];
    if (/\s/.test(char)) {
      index += 1;
      continue;
    }
    if (char === "/" && source[index + 1] === "/") {
      index = source.indexOf("\n", index + 2);
      if (index === -1) break;
      continue;
    }
    if (char === "/" && source[index + 1] === "*") {
      const close = source.indexOf("*/", index + 2);
      index = close === -1 ? source.length : close + 2;
      continue;
    }
    if (char === "'" || char === '"' || char === "`") {
      const quote = char;
      let value = "";
      index += 1;
      while (index < source.length && source[index] !== quote) {
        if (source[index] === "\\" && index + 1 < source.length) {
          value += source[index + 1];
          index += 2;
        } else {
          value += source[index];
          index += 1;
        }
      }
      if (source[index] === quote) index += 1;
      tokens.push({ kind: "string", value });
      continue;
    }
    if (/[A-Za-z_$]/.test(char)) {
      const start = index;
      index += 1;
      while (index < source.length && /[\w$]/.test(source[index])) index += 1;
      tokens.push({ kind: "identifier", value: source.slice(start, index) });
      continue;
    }
    tokens.push({ kind: "punctuation", value: char });
    index += 1;
  }
  return tokens;
}

function callArguments(tokens, openIndex) {
  if (tokens[openIndex]?.value !== "(") return undefined;
  const args = [];
  let start = openIndex + 1;
  let parentheses = 1;
  let brackets = 0;
  let braces = 0;
  for (let index = openIndex + 1; index < tokens.length; index += 1) {
    const value = tokens[index].value;
    if (value === "(") parentheses += 1;
    else if (value === ")") {
      parentheses -= 1;
      if (parentheses === 0) {
        if (index > start || args.length) args.push(tokens.slice(start, index));
        return { args, closeIndex: index };
      }
    } else if (value === "[") brackets += 1;
    else if (value === "]") brackets -= 1;
    else if (value === "{") braces += 1;
    else if (value === "}") braces -= 1;
    else if (value === "," && parentheses === 1 && brackets === 0 && braces === 0) {
      args.push(tokens.slice(start, index));
      start = index + 1;
    }
  }
  return undefined;
}

function stringArgument(argument) {
  return argument?.length === 1 && argument[0].kind === "string"
    ? argument[0].value.trim()
    : "";
}

function declarationTitle(tokens, closeIndex) {
  let next = closeIndex + 1;
  while (tokens[next]?.value === "." && tokens[next + 1]?.value === "each") {
    const eachCall = callArguments(tokens, next + 2);
    if (!eachCall) return "";
    next = eachCall.closeIndex + 1;
  }
  return tokens[next]?.value === "(" && tokens[next + 1]?.kind === "string"
    ? tokens[next + 1].value.trim()
    : "";
}

/**
 * Finds supported Vitest/Playwright opt-outs without a stable reason or a
 * condition marker that still matches their current gate.
 */
export function findUnreasonedOptionalSkips(files) {
  const violations = [];
  for (const file of files) {
    const tokens = tokenizeSource(file.content);
    for (let index = 0; index < tokens.length - 3; index += 1) {
      if (!["test", "it", "describe"].includes(tokens[index].value) ||
          tokens[index + 1].value !== "." ||
          !OPTIONAL_SKIP_METHODS.has(tokens[index + 2].value) ||
          tokens[index + 3].value !== "(") continue;

      const method = tokens[index + 2].value;
      const invocation = callArguments(tokens, index + 3);
      if (!invocation) continue;

      let reason = "";
      let title = "";
      let condition = "";
      let conditionMarker = "";
      if (method === "skipIf" || method === "skipUnless") {
        condition = normalizeExpression(
          invocation.args[0]?.map((token) => token.kind === "string"
            ? JSON.stringify(token.value)
            : token.value).join("") ?? "",
        );
        title = declarationTitle(tokens, invocation.closeIndex);
        reason = title.match(SKIP_REASON_MARKER)?.[1]?.trim() ?? "";
        conditionMarker = extractConditionMarker(title);
      } else if (stringArgument(invocation.args[0])) {
        // test.skip("title", callback) and test.fixme("title", callback) are
        // declaration-level opt-outs, not conditional calls with descriptions.
        reason = stringArgument(invocation.args[0])
          .match(SKIP_REASON_MARKER)?.[1]?.trim() ?? "";
      } else {
        reason = stringArgument(invocation.args[1]);
        condition = invocation.args[0]
          ?.map((token) => token.kind === "string" ? JSON.stringify(token.value) : token.value)
          .join("") ?? "";
        conditionMarker = extractConditionMarker(reason);
      }

      const issues = [];
      if (!reason) issues.push("is missing a stable skip reason");
      if (condition && !conditionMarker) {
        issues.push("is missing a [skip condition: ...] marker");
      } else if (condition && normalizeExpression(conditionMarker) !== condition) {
        issues.push("has a [skip condition: ...] marker that does not match its current gate");
      }
      if (issues.length) {
        violations.push({
          file: file.path,
          method,
          message: `${file.path}: ${tokens[index].value}.${method} ${issues.join(" and ")}`,
        });
      }
    }
  }
  return violations;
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
