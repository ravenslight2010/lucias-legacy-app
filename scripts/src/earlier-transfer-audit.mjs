import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { disposition } from "./earlier-transfer-dispositions.mjs";

export const SOURCE_REPOSITORY = "https://github.com/ravenslight2010/Lucias-Production-Assisstant";
export const BEFORE = "9e140aefabf652b793e21a8e4fc0a6cdffa1cbd8";
export const AFTER = "0c23b4ec6e4a42bfdcd41bfa85fd519f024e3f1f";
const root = fileURLToPath(new URL("../../", import.meta.url));
const jsonPath = path.join(root, "docs/testing/earlier-transfer-audit.json");
const markdownPath = path.join(root, "docs/testing/earlier-transfer-audit.md");
const hash = (text) => createHash("sha256").update(text).digest("hex");

// Parse declarations without importing/executing another application's tests.
// Dynamic declaration sites stay expressions, not invented expanded test counts.
export function declarations(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true,
    file.endsWith(".mjs") ? ts.ScriptKind.JS : file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const result = [];
  function visit(node) {
    if (ts.isCallExpression(node) && ["test", "it"].includes(node.expression.getText(source))) {
      const arg = node.arguments[0];
      if (arg) result.push({
        title: ts.isStringLiteralLike(arg) ? arg.text : arg.getText(source),
        line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
        declarationSha256: hash(node.getText(source)),
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return result;
}

export function validateAudit(audit, read = (file) => readFileSync(path.join(root, file), "utf8")) {
  if (audit.sourceRepository !== SOURCE_REPOSITORY || audit.before !== BEFORE || audit.after !== AFTER) {
    throw new Error("The earlier-transfer source boundary changed; review it explicitly.");
  }
  const seen = new Set();
  if (!Array.isArray(audit.entries) || audit.entries.length !== 82) {
    throw new Error("The reviewed 82-declaration boundary must not silently shrink or expand.");
  }
  for (const entry of audit.entries) {
    const id = `${entry.path}:${entry.line}`;
    if (seen.has(id)) throw new Error(`Duplicate source declaration: ${id}`);
    seen.add(id);
    if (!/^test\/[\w/-]+\.(?:test|spec)\.mjs$/.test(entry.path)
      || !/^[a-f0-9]{64}$/.test(entry.fileSha256)
      || !/^[a-f0-9]{64}$/.test(entry.declarationSha256)) throw new Error("Invalid source capture.");
    if (!["ported", "native-equivalent", "adapted", "not-applicable"].includes(entry.status)
      || entry.reason.length < 60) throw new Error(`Missing reviewed disposition: ${id}`);
    if (entry.status !== "not-applicable" && !entry.evidence.length) throw new Error(`Missing evidence: ${id}`);
    for (const evidence of entry.evidence) {
      if (evidence.path.includes("..") || path.isAbsolute(evidence.path)
        || !/\.(?:test|spec)\.(?:ts|tsx|mjs|mts)$/.test(evidence.path)) throw new Error("Unsafe evidence path.");
      const titles = declarations(evidence.path, read(evidence.path)).map((value) => value.title);
      if (!titles.includes(evidence.title)) throw new Error(`Stale executable evidence: ${evidence.path}: ${evidence.title}`);
    }
  }
  if (audit.declarationCount !== seen.size) throw new Error("Source declaration count mismatch.");
  return true;
}

export function renderAudit(audit) {
  const counts = {};
  for (const row of audit.entries) counts[row.status] = (counts[row.status] ?? 0) + 1;
  const text = (value) => value.replaceAll("|", "\\|").replaceAll("\n", " ");
  return [
    "# Earlier test additions: legacy destination audit", "",
    `Source: [${SOURCE_REPOSITORY.split("/").at(-1)}](${SOURCE_REPOSITORY}) at \`${AFTER}\`.`,
    `Compare against \`${BEFORE}\`, immediately before the first portable test-transfer commit.`,
    "Destination: **ravenslight2010/lucias-legacy-app**.", "",
    `Reviewed **${audit.declarationCount} added or changed declaration sites** in ${new Set(audit.entries.map((entry) => entry.path)).size} test files.`,
    "Dynamic templates/conditional titles count as declaration sites, not expanded runtime passes.",
    "Unchanged pre-existing native tests in the other app are not represented as newly transferred tests.", "",
    ...Object.entries(counts).map(([status, count]) => `- ${status}: ${count}`), "",
    "## Meaning and limits", "",
    "- **ported**: a compatible missing check was implemented against the real legacy app/tooling.",
    "- **native-equivalent**: the cited existing legacy assertion protects the same applicable boundary.",
    "- **adapted**: only the applicable legacy contract is covered; the reason explicitly identifies semantic differences.",
    "- **not-applicable**: the exact feature, data model, or old documentation tool does not exist here. This is **not a test pass**.",
    "",
    "This is an audit of the earlier authored additions, not an assertion-level parity claim for the 517-suite historical reference inventory.",
    "V1 already retains its own original shared-library, importer, API and browser suites; their execution status is reported by GitHub.",
    "A source pin, hash and executable title are traceability, not proof that a test passed. Read PR check results separately.",
    "No product feature is added merely to make an incompatible test transferable.", "",
    "## Shared helper coverage", "",
    `The earlier [browser fixture](${SOURCE_REPOSITORY}/blob/${AFTER}/test/browser/fixtures.mjs) failed journeys on uncaught page errors.`,
    "The legacy release smoke now applies that guard to all its lifecycle, report, reconnect and new transfer journeys in Chromium/WebKit/Firefox.",
    "It is not advertised as a new global fixture for every historical legacy spec.",
    "The old HTTP fixture depends on the other app's tables and request receipts; the ports use existing isolated legacy fixtures instead.", "",
    "## Every added or changed declaration", "",
    "| Earlier source | Destination / disposition | Reason |", "| --- | --- | --- |",
    ...audit.entries.map((entry) => {
      const source = `[${text(entry.path)}:${entry.line}](${SOURCE_REPOSITORY}/blob/${AFTER}/${entry.path}#L${entry.line}) — ${text(entry.title)}`;
      const evidence = entry.evidence.map((item) => `[${text(item.path)}](../../${item.path}) — ${text(item.title)}`).join("<br>");
      return `| ${source} | **${entry.status}**${evidence ? `<br>${evidence}` : ""} | ${text(entry.reason)} |`;
    }), "",
    "## Maintenance", "",
    "The JSON companion retains whole-source-file and individual declaration SHA-256 hashes.",
    "Run `pnpm test:transfer-audit` to reject missing, stale or non-executable destination references.",
    "Regenerate only after reviewing the source comparison and dispositions:",
    "`node scripts/src/earlier-transfer-audit.mjs --capture /path/to/public-source-checkout`.",
    "The generator reads pinned Git objects, never executes source tests, and does not read private workbooks or environment secrets.", "",
  ].join("\n");
}

export function captureAudit(sourceRoot) {
  const git = (...args) => execFileSync("git", args, { cwd: sourceRoot, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 });
  const files = git("diff", "--name-only", BEFORE, AFTER, "--", "test").trim().split("\n")
    .filter((file) => /\.(?:test|spec)\.mjs$/.test(file));
  const priorFiles = new Set(git("ls-tree", "-r", "--name-only", BEFORE, "--", "test").trim().split("\n"));
  const entries = [];
  for (const file of files) {
    const text = git("show", `${AFTER}:${file}`);
    const previous = priorFiles.has(file) ? declarations(file, git("show", `${BEFORE}:${file}`)) : [];
    for (const entry of declarations(file, text)) {
      if (previous.some((old) => old.title === entry.title && old.declarationSha256 === entry.declarationSha256)) continue;
      entries.push({ path: file, ...entry, fileSha256: hash(text), ...disposition(file, entry.title) });
    }
  }
  const audit = { formatVersion: 1, sourceRepository: SOURCE_REPOSITORY, before: BEFORE, after: AFTER,
    declarationCount: entries.length, entries };
  validateAudit(audit);
  return audit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const audit = process.argv[2] === "--capture" && process.argv[3]
    ? captureAudit(path.resolve(process.argv[3])) : JSON.parse(readFileSync(jsonPath, "utf8"));
  validateAudit(audit);
  mkdirSync(path.dirname(jsonPath), { recursive: true });
  writeFileSync(jsonPath, `${JSON.stringify(audit, null, 2)}\n`);
  writeFileSync(markdownPath, renderAudit(audit));
  console.log(`Earlier additions audited: ${audit.declarationCount} declaration sites.`);
}
