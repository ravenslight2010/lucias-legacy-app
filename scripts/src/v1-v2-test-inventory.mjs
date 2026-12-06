import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as ts from "typescript/unstable/ast";
import { parseTypeScriptSource } from "../../artifacts/run-calculator/scripts/typescript7-source.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const inventoryPath = "docs/testing/v1-v2-test-inventory.json";
const sourceRepo = "ravenslight2010/Replit-v2-main";
const sourceRevision = "b28f1264fa27b28013aca1f8339836908650bd8e";
const targetRevision = "3a1f43f";
const testPath = /^(artifacts|lib|scripts|v2)\/.*(?:\.(test|spec)\.(ts|tsx|mjs|mts|sql|sh)|\.integration\.mjs)$/;
const git = (dir, ...args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", maxBuffer: 20e6 });
const hash = text => createHash("sha256").update(text).digest("hex");

function revisionFiles(directory, revision, filenames) {
  // One batch avoids hundreds of Git processes in large historical checkouts.
  const output = execFileSync("git", ["-C", directory, "cat-file", "--batch"], {
    input: filenames.map(filename => `${revision}:${filename}\n`).join(""),
    maxBuffer: 100e6,
  });
  const files = new Map();
  let offset = 0;
  for (const filename of filenames) {
    const headerEnd = output.indexOf(10, offset);
    const header = output.subarray(offset, headerEnd).toString("utf8");
    const match = /^[a-f0-9]+ blob (\d+)$/.exec(header);
    if (!match) throw new Error(`Cannot read pinned test: ${filename}`);
    const end = headerEnd + 1 + Number(match[1]);
    files.set(filename, output.subarray(headerEnd + 1, end).toString("utf8"));
    offset = end + 1;
  }
  return files;
}

// Titles are navigation aids, not an assertion-equivalence or runtime pass count.
export function staticTitles(text, filename) {
  const { sourceFile: file } = parseTypeScriptSource(text, filename);
  const titles = [];
  function visit(node) {
    if (ts.isCallExpression(node) && /^(it|test)(\.(skip|only|todo))?$/.test(node.expression.getText(file))
      && node.arguments[0] && ts.isStringLiteralLikeNode(node.arguments[0])) {
      titles.push(node.arguments[0].text);
    }
    node.forEachChild(visit);
  }
  visit(file);
  return titles;
}

const adapted = {
  "v2/core/die-defaults.test.mjs": ["artifacts/run-calculator/src/v2DieScenarioTransfer.test.ts"],
  "v2/core/mix-plan.test.mjs": ["lib/mixes/src/v2ScenarioTransfer.test.ts"],
  "v2/core/source-workbook-import.test.mjs": ["lib/premix-import/src/index.test.ts"],
};

function disposition(filename) {
  if (adapted[filename]) return {
    status: "adapted-scenarios",
    evidence: adapted[filename],
    reason: filename.includes("die-defaults")
      ? "Blank-fill and switch preservation ported through V1's real resolver. V1 zero sentinels and unknown-die behavior differ; not full V2 parity."
      : filename.includes("mix-plan")
        ? "Make-day boundaries, unit conversion, prepared-stock subtraction and missing-amount scenarios use V1's real planner. V1 retains 15% loss and 20lb startup; no V2 ledger or frozen setup contract."
        : "The synthetic 51-sheet premix regression is retained. Other V2 source families, proposal schemas, source-cell qualification and bounds are not claimed transferred by this scenario.",
  };
  if (filename.startsWith("v2/")) return {
    status: "architecture-specific",
    evidence: [],
    reason: filename.includes("/db/")
      ? "Executes V2 PostgreSQL functions, migrations or cutover schema. V1 uses different tables and Express/Drizzle routes; copying this test would test an absent application."
      : filename.includes("write-gate") || filename.includes("service-worker")
        ? "Targets V2's offline-read-only, cache or session migration contract. V1 intentionally supports queued offline edits and has its own PWA tests."
        : "Imports V2-only server, worker, canonical command, setup/catalog, inventory/QC or parser contracts. Equivalent V1 domains already have native tests, but no assertion-level equivalence is claimed. Do not copy V2 production modules just to make a test pass.",
  };
  return {
    status: "not-directly-transferable",
    evidence: [],
    reason: filename.includes("/ai") || /forecast|Proactive|recipeAssist|voiceCommand|incidentsRecurrence/.test(filename)
      ? "The exact AI feature, client helper or route under test is absent from this legacy revision. Existing supported legacy AI/import routes retain their native tests; adding this file would require restoring product functionality."
      : filename.includes("corpus-harness")
        ? "Depends on a source-library corpus/harness absent from this archive. Private customer workbooks must not be copied into this public test transfer."
        : filename.includes("formResolver")
          ? "Imports a form resolver absent from this revision. Legacy form behavior has native component/form tests, not this newer resolver contract."
          : "Targets a source-repository-only generator, recovery/release tool, capability catalog, shell policy or V2 artifact. The required implementation is absent here; do not add a non-executable test or change the app's delivery policy.",
  };
}

export function capture(sourceDirectory) {
  const files = git(sourceDirectory, "ls-tree", "-r", "--name-only", sourceRevision)
    .trim().split("\n").filter(filename => testPath.test(filename)).sort();
  const targetFiles = new Set(git(root, "ls-tree", "-r", "--name-only", targetRevision).trim().split("\n"));
  const sourceContents = revisionFiles(sourceDirectory, sourceRevision, files);
  const targetContents = revisionFiles(root, targetRevision, files.filter(filename => targetFiles.has(filename)));
  const inventory = {
    schemaVersion: 1, sourceRepository: sourceRepo, sourceRevision,
    targetBaseRevision: git(root, "rev-parse", targetRevision).trim(),
    scope: "Tracked JS/TS, SQL and shell app test files; excludes Python platform-tool benchmarks, temporary V3 checkouts, snapshots, fixtures and generated assets. Presence is not a passing result or assertion-level equivalence.",
    entries: files.map(filename => {
      const source = sourceContents.get(filename);
      const entry = {
        source: filename, sourceSha256: hash(source),
        sourceUrl: `https://github.com/${sourceRepo}/blob/${sourceRevision}/${filename}`,
      };
      if (!targetFiles.has(filename)) return { ...entry, ...disposition(filename) };
      const target = targetContents.get(filename);
      const targetTitles = new Set(staticTitles(target, filename));
      return {
        ...entry, status: source === target ? "retained-identical" : "retained-version-differs",
        evidence: [filename], targetBaseSha256: hash(target),
        sourceTitlesNotFoundAtSamePath: staticTitles(source, filename).filter(title => !targetTitles.has(title)),
        reason: source === target
          ? "Same executable file already exists at the pinned legacy baseline; not duplicated."
          : "Same-path native suite already exists but differs. Source-only titles are listed for review, not automatically copied: several source expectations conflict with newer legacy fixes or removed features.",
      };
    }),
  };
  const reviewFilename = path.join(root, "docs/testing/v1-missing-test-review.json");
  if (existsSync(reviewFilename)) {
    const review = JSON.parse(readFileSync(reviewFilename, "utf8"));
    for (const entry of inventory.entries) {
      const individual = review.entries.find(candidate => candidate.source === entry.source);
      if (!individual) continue;
      Object.assign(entry, {
        status: individual.status,
        reason: individual.reason,
        evidence: individual.evidence.filter(filename => /\.(test|spec)\./.test(filename)),
        individualReview: "docs/testing/v1-missing-test-review.json",
      });
    }
  }
  return inventory;
}

export function validate(inventory, directory = root) {
  if (inventory.schemaVersion !== 1 || inventory.sourceRepository !== sourceRepo
    || inventory.sourceRevision !== sourceRevision || inventory.entries?.length !== 521
    || !/^[a-f0-9]{40}$/.test(inventory.targetBaseRevision)) {
    throw new Error("Unexpected inventory identity, source revision or file count");
  }
  const seen = new Set();
  const statuses = new Set(["retained-identical", "retained-version-differs", "adapted-scenarios", "architecture-specific",
    "restored-v1-tests", "retired-v1-feature", "requires-omitted-tooling", "different-source-lineage"]);
  for (const entry of inventory.entries) {
    if (!testPath.test(entry.source) || entry.source.split("/").includes("..") || seen.has(entry.source)
      || !/^[a-f0-9]{64}$/.test(entry.sourceSha256) || !statuses.has(entry.status) || !entry.reason
      || entry.sourceUrl !== `https://github.com/${sourceRepo}/blob/${sourceRevision}/${entry.source}`
      || !Array.isArray(entry.evidence)) throw new Error(`Invalid inventory entry: ${entry.source}`);
    seen.add(entry.source);
    if ((entry.status.startsWith("retained-") || entry.status === "adapted-scenarios" || entry.status === "restored-v1-tests") && !entry.evidence.length) {
      throw new Error(`Missing executable evidence: ${entry.source}`);
    }
    if (entry.status.startsWith("retained-") && !/^[a-f0-9]{64}$/.test(entry.targetBaseSha256)) {
      throw new Error(`Missing pinned target hash: ${entry.source}`);
    }
    for (const evidence of entry.evidence) {
      if (!testPath.test(evidence) || evidence.split("/").includes("..") || !existsSync(path.join(directory, evidence))) {
        throw new Error(`Stale executable evidence: ${evidence}`);
      }
      if ((entry.status === "adapted-scenarios" || entry.status === "restored-v1-tests") && !staticTitles(readFileSync(path.join(directory, evidence), "utf8"), evidence).length) {
        throw new Error(`Adapted evidence has no executable test declarations: ${evidence}`);
      }
    }
  }
  return inventory;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--capture" && process.argv[3]) {
    const inventory = validate(capture(path.resolve(process.argv[3])));
    writeFileSync(path.join(root, inventoryPath), `${JSON.stringify(inventory, null, 2)}\n`);
  } else {
    const inventory = validate(JSON.parse(readFileSync(path.join(root, inventoryPath), "utf8")));
    const totals = {};
    for (const entry of inventory.entries) totals[entry.status] = (totals[entry.status] ?? 0) + 1;
    console.log(JSON.stringify({ fileCount: inventory.entries.length, totals }));
  }
}
