import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { root, inventoryPath } from "./v1-v2-test-inventory.mjs";

export const reviewPath = "docs/testing/v1-missing-test-review.json";
const upstream = "https://github.com/ravenslight2010/Production-run-calculator";
const baseline = "5ef8ce1a9bfd181c0e48fa2ae214ee5e863d1e7e";
const snapshot = "587267735cf9f541b1ebd1513d8c68253163128a";
const candidateDigest = "6816a1b151bc464639680477a4ee8a5e7cce6154da4b311f7d1e6e609249c6e0";
const retirementCommits = [
  "c1a3ccba702b93893aae7e6d2425fedd14a82041",
  "d063403b84ce8f6d5efe734b7a006b39d4a929c9",
  "cf3fc5d6ecb4c753d2bd0242fdc40e5e3b45c19c",
];
export const reviewStatuses = new Set([
  "restored-v1-tests", "retired-v1-feature", "requires-omitted-tooling", "different-source-lineage",
]);
export function renderMissingReview(review) {
  return [
    "# Individual review of the 43 missing V1 test files",
    "",
    `Archive provenance: [the actual upstream V1 baseline](${upstream}/tree/${baseline}); standalone initial snapshot \`${snapshot}\`.`,
    "",
    "The earlier comparison used a different reference branch, not the archive's exact V1 lineage. Missing imports alone were not sufficient evidence for the earlier blanket classification.",
    "",
    "## Outcome",
    "",
    "- **3 source suites restored/adapted**: retained shared recipe context, parse-version guard, and recovery audit.",
    "- **27 suites explicitly retired upstream before the archive baseline**: each has its actual deletion commit below.",
    "- **10 depend on omitted tooling/private inputs**: still legitimate candidates if that infrastructure is deliberately restored; not passing tests and not declared inherently incompatible.",
    "- **3 belong to a different reference lineage**: no matching feature/tool exists in the pinned V1 baseline or initial archive.",
    "",
    "The recovered audit reports 3 PASS and 40 DIFFERENT, not 43 passing suites. DIFFERENT records an explicit scope/lineage omission; it does not certify equivalent runtime coverage. No retired runtime feature, private workbook, production data or upstream deployment policy was restored.",
    "",
    "Automatic GitHub repository checks execute both recovered tool suites; web unit discovery executes the six restored recipe-context cases. The parse-version guard can be invoked explicitly with two Git revisions; this transfer does not silently add a new PR policy.",
    "",
    ...review.entries.flatMap(entry => [
      `## ${entry.source}`,
      "",
      `**${entry.status}** — [reference test](${entry.sourceUrl}).`,
      "",
      `Pinned upstream baseline: **${entry.baselineTestPresent ? "present" : "absent"}**. Initial archive snapshot: **absent**.`,
      ...(entry.removalUrl ? [`Upstream history: [explicit removal](${entry.removalUrl}).`] : []),
      "",
      entry.reason,
      ...(entry.evidence.length ? ["", `Recovered evidence: ${entry.evidence.map(filename => `\`${filename}\``).join(", ")}.`] : []),
      "",
    ]),
    "## Reproduce",
    "",
    "```sh",
    "pnpm run test:transfer-audit",
    "pnpm run audit:recovery -- --json",
    "node scripts/src/v1-missing-test-review.mjs",
    "node scripts/src/check-model-version-bump.mjs BASE_REV TARGET_REV",
    "```",
    "",
    "Regeneration requires the reviewed upstream Git objects: `node scripts/src/v1-missing-test-review.mjs --capture /path/to/reference-checkout`, then regenerate the V1/V2 inventory. It reads source and Git metadata only.",
    "",
  ].join("\n");
}
const restored = {
  "artifacts/run-calculator/src/recipeAssistContext.test.ts": {
    evidence: ["artifacts/run-calculator/src/recipeAssistContext.test.ts", "lib/recipe-apply/src/index.ts"],
    reason: "The old assistant UI and tests were retired together, but buildRecipeAssistContext remains. The archived shared implementation is byte-identical to the pinned upstream baseline. Restored all six source cases without reviving the assistant UI.",
  },
  "scripts/src/check-model-version-bump.test.sh": {
    evidence: ["scripts/src/check-model-version-bump.test.mjs", "scripts/src/check-model-version-bump.mjs"],
    reason: "The archive omitted the script package, not an obsolete importer requirement. Adapted the four original shell acceptance cases to a Node guard that reads the actual shared SPEC_IMPORT_PARSE_VERSION alias. Added primary/backup model, comment, literal-version, unreadable-version and bad-revision cases. Its tests run automatically; invoking the guard on a proposed code diff remains explicit.",
  },
  "scripts/src/recovery-audit.test.mts": {
    evidence: ["scripts/src/recovery-audit.test.mts", "scripts/src/recovery-audit.mts"],
    reason: "A portable omitted V1 tool and its pass/missing/intentional-difference assertions were recovered. Added explicit Node test registration, duplicate-id and repository-path checks. It now audits this exact reviewed candidate manifest, not the upstream app's unrelated feature manifest.",
  },
};
const otherReasons = {
  "artifacts/run-calculator/src/formResolver.test.tsx": "Neither the resolver nor its tests exists at the archive's pinned upstream baseline or initial snapshot. The supplied reference branch has a separate formResolver implementation. Restoring it would change current form validation, not recover a dropped archive test. This is a lineage difference, not proof the test is invalid.",
  "scripts/src/capability-catalog.test.mjs": "This cross-version feature-catalog generator is in the reference branch, not the pinned V1 baseline or archive. Its catalog inputs and generator are absent; it is not a runtime V1 regression suite.",
  "scripts/src/v2-artifact-release-check.test.mjs": "Tests the V2 artifact publishing gate. It is absent from the pinned V1 baseline and archive; bringing it back requires V2 manifests/build outputs expressly outside this V1-only repository.",
};
const tooling = {
  "lib/api-spec/check-generated.test.sh": "Tests isolated Orval regeneration, including concurrent runs and stale-output failure. The archive omitted lib/api-spec, its OpenAPI/toolchain configuration and package, while retaining generated consumers. Restoring generator coverage requires that complete compatible toolchain, not just this shell file.",
  "lib/corpus-harness/src/corpus.test.ts": "Tests real customer source-library files and snapshots. SOURCE.md and README explicitly exclude customer workbooks and bundled reconciliation evidence. Existing synthetic parser tests remain valid, but they are not a replacement for private-corpus qualification.",
  "scripts/src/check-shell-inventory.test.sh": "Tests the upstream scripts/package.json shellcheck inventory. That package and guard were omitted from the archive. This is a restorable tooling candidate, not an unsupported V1 runtime feature; it requires defining the archive's own maintained shell inventory.",
  "scripts/src/check-workflows.test.sh": "Tests upstream actionlint pins, release workflows and .replit workflow topology absent from the standalone archive. The legacy repository has native ci-workflows tests for its actual five-gate topology. Copying upstream configuration expectations would enforce the wrong pipelines.",
  "scripts/src/compare-source-audit.test.mts": "Combines synthetic parser assertions with actual source-library workbooks and retained source-comparison report contracts. The comparison/capture tool and evidence are omitted from this public archive. Synthetic importer suites remain; this exact source-audit test needs separately scoped tooling/private inputs.",
  "scripts/src/push-main.test.sh": "Tests the upstream direct-to-main commit/signature/push wrapper. The wrapper and its policy configuration are absent from the archive. Installing it would add a new delivery path, not merely archive test coverage; this transfer continues to use a PR.",
  "scripts/src/release-concurrency-stress.test.mts": "Requires the omitted release-check runner, capacity calibration and multi-process stage protocol. The archive's actual disposable workload and CI job tests are retained. Restoring the original test requires the release-runner subsystem.",
  "scripts/src/release-evidence.test.mts": "Requires the omitted release-check stage runner and V2 browser-failure helper. The archive explicitly excludes V2. These source report-format assertions cannot execute by copying the test alone; the legacy readiness evaluator has its own coverage.",
  "scripts/src/release-resume.integration.test.mts": "Executes the omitted release-check runner, checkpoints, shard budgets and resume artifacts in child processes. It needs the complete upstream release-stage contract. The legacy five-workflow readiness gate is a different, independently tested implementation.",
  "scripts/src/skill-catalog.test.mts": "Requires the omitted upstream skill-catalog scanner and platform skill-root conventions. It checks agent tooling, not V1 app behavior. Restoring it requires defining this standalone repository's own skill roots and policy.",
};
const git = (directory, ...args) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8", maxBuffer: 20e6 });

export function validateMissingReview(review, directory = root) {
  const paths = review.entries?.map(entry => entry.source).sort();
  const digest = createHash("sha256").update(paths?.join("\n") ?? "").digest("hex");
  if (review.schemaVersion !== 1 || review.upstreamBaseline !== baseline || review.archiveSnapshot !== snapshot
    || review.entries?.length !== 43 || digest !== candidateDigest) throw new Error("Missing-test review identity or candidate set changed");
  for (const entry of review.entries) {
    if (!reviewStatuses.has(entry.status) || !entry.reason || typeof entry.baselineTestPresent !== "boolean"
      || entry.archiveSnapshotTestPresent !== false) throw new Error(`Incomplete individual review: ${entry.source}`);
    if (entry.status === "retired-v1-feature" && !retirementCommits.includes(entry.removalCommit)) {
      throw new Error(`Retirement needs an upstream removal commit: ${entry.source}`);
    }
    if (entry.status === "retired-v1-feature" && entry.baselineTestPresent) {
      throw new Error(`A test present at the archive baseline cannot be declared retired: ${entry.source}`);
    }
    if (entry.status === "requires-omitted-tooling" && !entry.baselineTestPresent) {
      throw new Error(`Omitted V1 tooling must exist in the pinned baseline: ${entry.source}`);
    }
    if (entry.status === "restored-v1-tests" && !entry.evidence?.length) throw new Error("Restored coverage needs executable evidence");
    for (const evidence of entry.evidence ?? []) {
      if (path.isAbsolute(evidence) || evidence.split("/").includes("..") || !existsSync(path.join(directory, evidence))) {
        throw new Error(`Missing restored evidence: ${evidence}`);
      }
    }
  }
  return review;
}

function capture(sourceDirectory) {
  const inventory = JSON.parse(readFileSync(path.join(root, inventoryPath), "utf8"));
  const candidates = inventory.entries.filter(entry => entry.status === "not-directly-transferable" || reviewStatuses.has(entry.status));
  const deletedAt = new Map();
  for (const revision of retirementCommits) {
    for (const filename of git(sourceDirectory, "diff-tree", "--no-commit-id", "--name-only", "--diff-filter=D", "-r", revision).trim().split("\n")) {
      deletedAt.set(filename, revision);
    }
  }
  const baselineFiles = new Set(git(sourceDirectory, "ls-tree", "-r", "--name-only", baseline).trim().split("\n"));
  const archiveFiles = new Set(git(root, "ls-tree", "-r", "--name-only", snapshot).trim().split("\n"));
  return validateMissingReview({
    schemaVersion: 1, upstreamBaseline: baseline, archiveSnapshot: snapshot,
    baselineUrl: `${upstream}/tree/${baseline}`,
    entries: candidates.map(candidate => {
      const source = candidate.source;
      const removalCommit = deletedAt.get(source);
      const review = restored[source]
        ? { status: "restored-v1-tests", ...restored[source] }
        : removalCommit
          ? { status: "retired-v1-feature", evidence: [],
            reason: "Upstream explicitly deleted this test before the pinned archive baseline, together with its broad AI/helper feature. The archive did not accidentally drop it. Current retained deterministic Operations Insights, importer AI boundaries and incident-redaction tests remain; reintroducing the retired product feature is outside a test transfer." }
          : tooling[source]
            ? { status: "requires-omitted-tooling", evidence: [], reason: tooling[source] }
            : otherReasons[source]
              ? { status: "different-source-lineage", evidence: [], reason: otherReasons[source] }
              : (() => { throw new Error(`Unreviewed candidate: ${source}`); })();
      return {
        source, sourceUrl: candidate.sourceUrl,
        baselineTestPresent: baselineFiles.has(source), archiveSnapshotTestPresent: archiveFiles.has(source),
        ...(removalCommit ? { removalCommit, removalUrl: `${upstream}/commit/${removalCommit}` } : {}),
        ...review,
      };
    }),
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--capture" && process.argv[3]) {
    const review = capture(path.resolve(process.argv[3]));
    writeFileSync(path.join(root, reviewPath), `${JSON.stringify(review, null, 2)}\n`);
    writeFileSync(path.join(root, "docs/testing/v1-missing-test-review.md"), renderMissingReview(review));
    const manifest = { version: 1, description: "Only the 43 individually reviewed V1 test candidates; DIFFERENT is an explicit omission, not a passing test or complete app recovery.", entries: review.entries.map((entry, index) => ({
      id: `v1-test-${index + 1}`, feature: entry.source,
      files: entry.status === "restored-v1-tests" ? entry.evidence : [entry.source],
      ...(entry.status === "restored-v1-tests" ? {} : { intentionalDifference: `${entry.status}: ${entry.reason}` }),
    })) };
    writeFileSync(path.join(root, "scripts/recovery-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  } else {
    const review = validateMissingReview(JSON.parse(readFileSync(path.join(root, reviewPath), "utf8")));
    const totals = {};
    for (const entry of review.entries) totals[entry.status] = (totals[entry.status] ?? 0) + 1;
    console.log(JSON.stringify({ reviewed: review.entries.length, totals }));
  }
}
