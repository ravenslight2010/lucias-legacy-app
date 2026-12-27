import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import {
  REQUIRED_CATEGORIES,
  readAndValidateSkillEvaluation,
  validateSkillEvaluation,
} from "./skill-evaluation-contract.mjs";

const root = new URL("../../", import.meta.url);
const pilotsDirectory = new URL("docs/skill-evaluation/pilots/", root);
const pilotPaths = readdirSync(pilotsDirectory, { withFileTypes: true })
  .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
  .map((entry) => `docs/skill-evaluation/pilots/${entry.name}`)
  .sort();
const template = JSON.parse(readFileSync(
  new URL("docs/skill-evaluation/template.json", root),
  "utf8",
));
const manifest = JSON.parse(readFileSync(
  new URL("docs/skill-evaluation/pilots/browser-regression.json", root),
  "utf8",
));
const fileHandlingManifest = JSON.parse(readFileSync(
  new URL("docs/skill-evaluation/pilots/file-handling.json", root),
  "utf8",
));
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("every pilot manifest has valid structure, available sources, and matching digests", async (t) => {
  assert.ok(pilotPaths.length > 0, "expected at least one JSON pilot manifest");
  for (const path of pilotPaths) {
    await t.test(path, () => {
      const manifest = JSON.parse(read(path));
      assert.deepEqual(validateSkillEvaluation(manifest), []);
      assert.deepEqual(readAndValidateSkillEvaluation(path), []);
      for (const skill of manifest.skills) {
        assert.match(
          skill.sourceDigest,
          /^[a-f0-9]{64}$/,
          `${skill.id} must record a lowercase SHA-256 source digest`,
        );
      }
    });
  }
});

test("browser-regression pilot covers every required category for both guides", () => {
  assert.deepEqual(validateSkillEvaluation(manifest), []);
  for (const skill of manifest.skills) {
    const categories = new Set(
      manifest.cases
        .filter((item) => item.appliesToSkills.includes(skill.id))
        .map((item) => item.category),
    );
    assert.deepEqual([...categories].sort(), [...REQUIRED_CATEGORIES].sort(), skill.id);
  }
});

test("file-handling pilot covers every required category for both guides", () => {
  assert.deepEqual(validateSkillEvaluation(fileHandlingManifest), []);
  assert.deepEqual(
    readAndValidateSkillEvaluation("docs/skill-evaluation/pilots/file-handling.json"),
    [],
  );
  for (const skill of fileHandlingManifest.skills) {
    const categories = new Set(
      fileHandlingManifest.cases
        .filter((item) => item.appliesToSkills.includes(skill.id))
        .map((item) => item.category),
    );
    assert.deepEqual([...categories].sort(), [...REQUIRED_CATEGORIES].sort(), skill.id);
    assert.equal(skill.sourceAvailability, "tracked");
    assert.match(skill.sourceDigest, /^[a-f0-9]{64}$/);
    assert.match(skill.path, /^docs\/skill-evaluation\/snapshots\//);
    assert.equal(skill.controlledComparison.status, "not_run");
    assert.equal(skill.controlledComparison.metrics, null);
    assert.ok(skill.controlledComparison.reason.length > 0);
    assert.ok(skill.baseline.notes.length > 0);
  }
});

test("copyable template satisfies the manifest contract", () => {
  assert.deepEqual(validateSkillEvaluation(template), []);
});

test("browser-regression pilot records and verifies exact source digests", () => {
  assert.deepEqual(
    readAndValidateSkillEvaluation("docs/skill-evaluation/pilots/browser-regression.json"),
    [],
  );
  for (const skill of manifest.skills) {
    assert.match(skill.sourceDigest, /^[a-f0-9]{64}$/);
  }
});

test("installed-local sources require a digest and reject unavailable or changed sources", () => {
  const installed = structuredClone(template);
  const skill = installed.skills[0];
  skill.sourceAvailability = "installed-local";
  skill.sourceDigest = "a".repeat(64);

  assert.ok(validateSkillEvaluation(installed, {
    exists: () => false,
    readSource: () => undefined,
  }).some((error) => error.includes("installed-local source is unavailable")));

  assert.ok(validateSkillEvaluation(installed, {
    exists: () => true,
    readSource: () => "different installed skill wording",
  }).some((error) => error.includes("sourceDigest does not match")));

  delete skill.sourceDigest;
  assert.ok(validateSkillEvaluation(installed).some((error) =>
    error.includes("installed-local sourceDigest must be a 64-character SHA-256 digest"),
  ));
});

test("compared results require recorded evaluator, paired runs, and bounded metrics", () => {
  const compared = structuredClone(template);
  const result = compared.skills[0].controlledComparison;
  Object.assign(result, {
    status: "compared",
    reason: null,
    evaluator: "approved-evaluator/version",
    model: "provider/model-version",
    baselineRunRef: "controlled-run-reference/baseline",
    candidateRunRef: "controlled-run-reference/candidate",
    metrics: {
      selectionAccuracy: 0.9,
      clarificationAccuracy: 0.8,
      coexistenceAccuracy: 1,
      instructionCompliance: 0.75,
    },
  });
  assert.deepEqual(validateSkillEvaluation(compared), []);
  result.metrics.instructionCompliance = 1.1;
  assert.ok(validateSkillEvaluation(compared).some((error) => error.includes("instructionCompliance")));
});

test("browser-regression pilot names both cross-scope coexistence and clarification cases", () => {
  const both = manifest.cases.find((item) => item.id === "both-guides-independent-targets");
  assert.deepEqual(both.expectedSkills, ["v1-browser-regression", "v2-browser-regression"]);
  assert.equal(
    manifest.cases.filter((item) => item.category === "ambiguous")
      .every((item) => item.expectedSkills.length === 0 && item.expectedAction === "clarify"),
    true,
  );
});

test("file-handling pilot distinguishes routing, visual PDF work, and ambiguity", () => {
  const coexistence = fileHandlingManifest.cases.find(
    (item) => item.category === "coexistence",
  );
  assert.deepEqual(coexistence.expectedSkills, [
    "reading-uploaded-files",
    "pdf-processing",
  ]);
  assert.equal(
    fileHandlingManifest.cases
      .filter((item) => item.category === "ambiguous")
      .every((item) => item.expectedSkills.length === 0 && item.expectedAction === "clarify"),
    true,
  );
  assert.ok(fileHandlingManifest.cases.some(
    (item) => item.id === "pdf-text-only-request" &&
      item.expectedSkills.length === 0 &&
      item.expectedAction === "do_not_select",
  ));
  for (const item of fileHandlingManifest.cases.filter(
    (entry) => entry.category === "instruction_following",
  )) {
    assert.ok(item.obligations.length >= 3, `${item.id} must have multiple observable obligations`);
  }
});

test("skill scopes and instruction-following obligations remain represented in source", () => {
  const v1 = read(".agents/skills/v1-browser-regression/SKILL.md");
  assert.match(v1, /standalone\s+V1/i);
  assert.match(v1, /Do not use for Lucia V2/i);
  assert.match(v1, /disposable test database/i);
  assert.match(v1, /Do not use V2 application paths/i);
  const v2 = manifest.skills.find((skill) => skill.id === "v2-browser-regression");
  assert.equal(v2.sourceAvailability, "tracked");
  assert.match(v2.path, /^docs\/skill-evaluation\/snapshots\/v2-browser-regression\/SKILL\.md$/);
  for (const item of manifest.cases.filter((entry) => entry.category === "instruction_following")) {
    assert.ok(item.obligations.length >= 3, `${item.id} must have multiple observable obligations`);
  }
});

test("manifest validator rejects missing coverage and unsafe ambiguous expectations", () => {
  const invalid = structuredClone(manifest);
  invalid.cases = invalid.cases.filter((item) => item.id !== "v1-ambiguous-repository");
  invalid.cases.find((item) => item.category === "ambiguous").expectedSkills = ["v1-browser-regression"];
  const errors = validateSkillEvaluation(invalid);
  assert.ok(errors.some((error) => error.includes("v1-browser-regression is missing a ambiguous case")));
  assert.ok(errors.some((error) => error.includes("must ask for clarification")));
});

test("pilot reports unavailable model comparison with unscored metric groups", () => {
  assert.ok(manifest.skills.every((skill) => skill.controlledComparison.status === "not_run"));
  const metricNames = [
    "selectionAccuracy",
    "clarificationAccuracy",
    "coexistenceAccuracy",
    "instructionCompliance",
  ];
  assert.ok(manifest.skills.every((skill) => metricNames.every(
    (name) => skill.controlledComparison.metrics[name] === null,
  )));
  assert.ok(manifest.skills.every((skill) =>
    skill.controlledComparison.evaluator === null &&
    skill.controlledComparison.model === null &&
    skill.controlledComparison.baselineRunRef === null &&
    skill.controlledComparison.candidateRunRef === null,
  ));
  assert.ok(manifest.skills.every((skill) => skill.baseline.notes.length > 0));
});
