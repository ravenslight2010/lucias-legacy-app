import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const REQUIRED_CATEGORIES = [
  "should_trigger",
  "should_not_trigger",
  "ambiguous",
  "coexistence",
  "instruction_following",
];

const ACTION_BY_CATEGORY = {
  should_trigger: "select",
  should_not_trigger: "do_not_select",
  ambiguous: "clarify",
  coexistence: "select_all",
  instruction_following: "follow_instructions",
};

export function validateSkillEvaluation(
  manifest,
  { exists = () => true, readSource = () => undefined } = {},
) {
  const errors = [];
  const add = (message) => errors.push(message);
  if (manifest?.schemaVersion !== 1) add("schemaVersion must be 1");
  if (typeof manifest?.evaluation !== "string" || !manifest.evaluation.trim()) {
    add("evaluation must be a non-empty string");
  }
  if (!Array.isArray(manifest?.skills) || manifest.skills.length === 0) {
    add("skills must contain at least one skill");
  }
  if (!Array.isArray(manifest?.cases) || manifest.cases.length === 0) {
    add("cases must contain at least one case");
  }

  const skillIds = new Set();
  for (const skill of manifest?.skills ?? []) {
    if (!skill?.id || skillIds.has(skill.id)) add(`skill id is missing or duplicated: ${skill?.id ?? ""}`);
    else skillIds.add(skill.id);
    if (typeof skill?.path !== "string" || !skill.path.endsWith("/SKILL.md")) {
      add(`${skill?.id ?? "skill"} path must point to a SKILL.md`);
    }
    if (!["tracked", "installed-local"].includes(skill?.sourceAvailability)) {
      add(`${skill?.id ?? "skill"} sourceAvailability must be tracked or installed-local`);
    }
    if (skill?.sourceAvailability && !exists(skill.path)) {
      add(`${skill?.id ?? "skill"} ${skill.sourceAvailability} source is unavailable at ${skill.path}`);
    }
    const digest = skill?.sourceDigest;
    const validDigest = typeof digest === "string" && /^[a-f0-9]{64}$/i.test(digest);
    if (skill?.sourceAvailability === "installed-local" && !validDigest) {
      add(`${skill?.id ?? "skill"} installed-local sourceDigest must be a 64-character SHA-256 digest`);
    } else if (digest !== undefined && digest !== null && !validDigest) {
      add(`${skill?.id ?? "skill"} sourceDigest must be a 64-character SHA-256 digest or null`);
    }
    if (validDigest) {
      try {
        const source = readSource(skill.path);
        if (source !== undefined) {
          const actualDigest = createHash("sha256").update(source).digest("hex");
          if (actualDigest !== digest.toLowerCase()) {
            add(`${skill?.id ?? "skill"} sourceDigest does not match the current source at ${skill.path}`);
          }
        }
      } catch {
        // The availability check above reports missing or unreadable source files.
      }
    }
    if (!["previous-version", "no-skill"].includes(skill?.baseline?.kind)) {
      add(`${skill?.id ?? "skill"} baseline.kind must be previous-version or no-skill`);
    }
    if (typeof skill?.baseline?.revision !== "string" || !skill.baseline.revision.trim()) {
      add(`${skill?.id ?? "skill"} baseline.revision must be recorded`);
    }
    if (typeof skill?.baseline?.notes !== "string" || !skill.baseline.notes.trim()) {
      add(`${skill?.id ?? "skill"} baseline.notes must explain the result or limitation`);
    }
    const comparison = skill?.controlledComparison;
    if (!["not_run", "compared"].includes(comparison?.status)) {
      add(`${skill?.id ?? "skill"} controlledComparison.status is invalid`);
    } else if (comparison.status === "not_run") {
      if (typeof comparison.reason !== "string" || !comparison.reason.trim()) {
        add(`${skill.id} must explain why controlled comparison was not run`);
      }
    } else {
      for (const field of ["evaluator", "model", "baselineRunRef", "candidateRunRef"]) {
        if (typeof comparison[field] !== "string" || !comparison[field].trim()) {
          add(`${skill.id} compared results must record ${field}`);
        }
      }
      const metricNames = [
        "selectionAccuracy",
        "clarificationAccuracy",
        "coexistenceAccuracy",
        "instructionCompliance",
      ];
      for (const name of metricNames) {
        if (typeof comparison.metrics?.[name] !== "number" ||
            comparison.metrics[name] < 0 || comparison.metrics[name] > 1) {
          add(`${skill.id} compared results must include ${name} from 0 to 1`);
        }
      }
    }
  }

  const caseIds = new Set();
  const categoriesBySkill = new Map([...skillIds].map((id) => [id, new Set()]));
  for (const item of manifest?.cases ?? []) {
    if (!item?.id || caseIds.has(item.id)) add(`case id is missing or duplicated: ${item?.id ?? ""}`);
    else caseIds.add(item.id);
    if (!REQUIRED_CATEGORIES.includes(item?.category)) {
      add(`${item?.id ?? "case"} has an unsupported category`);
      continue;
    }
    if (typeof item?.prompt !== "string" || !item.prompt.trim()) add(`${item.id} prompt is required`);
    if (!Array.isArray(item?.expectedSkills)) add(`${item.id} expectedSkills must be an array`);
    if (!Array.isArray(item?.appliesToSkills) || item.appliesToSkills.length === 0) {
      add(`${item.id} appliesToSkills must identify at least one evaluated skill`);
    }
    for (const id of item?.appliesToSkills ?? []) {
      if (!skillIds.has(id)) add(`${item.id} appliesToSkills references unknown skill ${id}`);
      else categoriesBySkill.get(id).add(item.category);
    }
    for (const id of item?.expectedSkills ?? []) {
      if (!skillIds.has(id)) add(`${item.id} references unknown skill ${id}`);
    }
    if (item?.expectedAction !== ACTION_BY_CATEGORY[item.category]) {
      add(`${item.id} expectedAction must be ${ACTION_BY_CATEGORY[item.category]}`);
    }
    if (item.category === "ambiguous" && (item.expectedSkills?.length !== 0 || item.expectedAction !== "clarify")) {
      add(`${item.id} must ask for clarification without selecting a skill`);
    }
    if (item.category === "should_not_trigger" && item.expectedSkills?.length !== 0) {
      add(`${item.id} must not select a skill`);
    }
    if (item.category === "should_trigger" && (item.expectedSkills?.length ?? 0) === 0) {
      add(`${item.id} must select at least one skill`);
    }
    if (item.category === "coexistence" && (item.expectedSkills?.length ?? 0) < 2) {
      add(`${item.id} must expect at least two skills`);
    }
    if (item.category === "instruction_following" &&
        (!Array.isArray(item.obligations) || item.obligations.length === 0 ||
         item.expectedSkills?.length !== 1)) {
      add(`${item.id} must name one skill and at least one observable obligation`);
    }
  }

  for (const [id, categories] of categoriesBySkill) {
    for (const category of REQUIRED_CATEGORIES) {
      if (!categories.has(category)) add(`${id} is missing a ${category} case`);
    }
  }
  return errors;
}

export function readAndValidateSkillEvaluation(path) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return [`${path}: ${error.message}`];
  }
  return validateSkillEvaluation(manifest, {
    exists: (relativePath) => {
      try {
        readFileSync(new URL(`../../${relativePath}`, import.meta.url));
        return true;
      } catch {
        return false;
      }
    },
    readSource: (relativePath) => readFileSync(
      new URL(`../../${relativePath}`, import.meta.url),
    ),
  }).map((error) => `${path}: ${error}`);
}

if (process.argv[1] && import.meta.url === new URL(process.argv[1], "file:").href) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    console.error("Usage: node scripts/src/skill-evaluation-contract.mjs <manifest.json> [...]");
    process.exitCode = 2;
  } else {
    const errors = files.flatMap(readAndValidateSkillEvaluation);
    if (errors.length) {
      console.error(errors.join("\n"));
      process.exitCode = 1;
    } else {
      console.log(`Validated ${files.length} skill evaluation manifest(s).`);
    }
  }
}
