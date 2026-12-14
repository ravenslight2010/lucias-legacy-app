import assert from "node:assert/strict";
import test from "node:test";
import { checkModelVersionBump, checkRevisions } from "./check-model-version-bump.mjs";

const base = () => ({
  models: 'export const AI_MODELS = {full: "primary"};\nexport const MODEL_FALLBACKS = ["backup"];',
  prompt: 'export const prompt = "original";',
  sanitizer: 'export const SPEC_IMPORT_PARSE_VERSION = "10";\nexport type ParsedRecipe = { name: string };',
  client: "export const SPEC_PARSE_VERSION = SPEC_IMPORT_PARSE_VERSION;",
});

// Preserve all four original shell-test acceptance boundaries, without
// relying on the source repo's obsolete literal client-version declaration.
for (const key of ["prompt", "sanitizer"]) {
  for (const bump of [false, true]) {
    test(`V1 guard ${bump ? "accepts" : "rejects"} ${key} change ${bump ? "with" : "without"} a parse-version bump`, () => {
      const before = base();
      const after = { ...before, [key]: `${before[key]}\nexport const changed = true;` };
      if (bump) after.sanitizer = after.sanitizer.replace('"10"', '"11"');
      assert.equal(checkModelVersionBump(before, after).status, bump ? "pass" : "fail");
    });
  }
}

test("primary model changes need a bump but backup-only changes do not", () => {
  const before = base();
  assert.equal(checkModelVersionBump(before, {
    ...before, models: before.models.replace('"primary"', '"replacement"'),
  }).status, "fail");
  assert.equal(checkModelVersionBump(before, {
    ...before, models: before.models.replace('"backup"', '"another-backup"'),
  }).status, "pass");
});

test("comment-only changes do not require a bump", () => {
  const before = base();
  assert.equal(checkModelVersionBump(before, {
    ...before, prompt: `${before.prompt}\n// clarify the retained behavior`,
  }).status, "pass");
});

test("AST normalization ignores formatting without ignoring operators or literal contents", () => {
  const before = { ...base(), prompt: 'export const prompt = left + "a b";' };
  assert.equal(checkModelVersionBump(before, {
    ...before, prompt: 'export /* note */ const prompt=left+"a b";',
  }).status, "pass");
  for (const prompt of ['export const prompt = left - "a b";', 'export const prompt = left + "ab";']) {
    assert.equal(checkModelVersionBump(before, { ...before, prompt }).status, "fail");
  }
});

test("unreadable target versions fail closed instead of silently skipping", () => {
  const before = base();
  assert.equal(checkModelVersionBump(before, {
    ...before, sanitizer: before.sanitizer.replace('"10"', "unknownVersion"),
    prompt: 'export const prompt = "changed";',
  }).status, "fail");
});

test("literal legacy client versions are also supported", () => {
  const before = { ...base(), client: 'export const SPEC_PARSE_VERSION = "10";' };
  assert.equal(checkModelVersionBump(before, {
    ...before, prompt: 'export const prompt = "changed";',
    client: 'export const SPEC_PARSE_VERSION = "11";',
  }).status, "pass");
});

test("unreadable Git revisions cannot become a passing guard", () => {
  assert.throws(() => checkRevisions(import.meta.dirname, "no-such-revision", "HEAD"));
});
