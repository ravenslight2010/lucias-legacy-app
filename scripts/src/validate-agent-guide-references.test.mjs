import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  selectProjectGuidePaths,
  validateGuideReferences,
} from "./validate-agent-guide-references.mjs";

function fixture(t) {
  const rootDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "guide-reference-check-"),
  );
  t.after(() => fs.rmSync(rootDir, { recursive: true, force: true }));

  const guidePath = ".agents/skills/example/SKILL.md";
  const packageFiles = ["package.json", "packages/example/package.json"];
  for (const relativePath of [guidePath, "docs/guide.md", ...packageFiles]) {
    const absolutePath = path.join(rootDir, relativePath);
    fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  }
  fs.writeFileSync(
    path.join(rootDir, "package.json"),
    JSON.stringify({
      name: "example-root",
      scripts: { "check:guides": "node scripts/check.mjs" },
    }),
  );
  fs.writeFileSync(
    path.join(rootDir, "packages/example/package.json"),
    JSON.stringify({
      name: "@workspace/example",
      scripts: { test: "node --test" },
    }),
  );
  fs.writeFileSync(path.join(rootDir, guidePath), "# Example skill guide\n");
  fs.writeFileSync(path.join(rootDir, "docs/guide.md"), "# Guide\n");
  return { rootDir, guidePath, packageFiles };
}

function validate(fixtureData, markdown) {
  return validatePath(fixtureData, fixtureData.guidePath, markdown);
}

function validatePath(fixtureData, guidePath, markdown) {
  fs.writeFileSync(path.join(fixtureData.rootDir, guidePath), markdown);
  return validateGuideReferences({
    rootDir: fixtureData.rootDir,
    guidePaths: [guidePath],
    packageFiles: fixtureData.packageFiles,
  });
}

test("selects active project guides without generated, vendored, or snapshot files", () => {
  assert.deepEqual(
    selectProjectGuidePaths([
      "README.md",
      "SOURCE.md",
      "replit.md",
      "docs/guide.md",
      "docs/testing/review.md",
      "docs/skill-evaluation/snapshots/v2-browser-regression/SKILL.md",
      "docs/skill-evaluation/snapshots/reading-uploaded-files/SKILL.md",
      "docs/generated/report.md",
      "docs/generated-artifacts/report.md",
      "docs/vendor/reference.md",
      "docs/node_modules/package/README.md",
      "artifacts/run-calculator/README.md",
      "artifacts/api-server/src/routes/README.md",
      "packages/example/README.md",
      "lib/db/dev/README.md",
      "artifacts/run-calculator/dist/README.md",
      "packages/example/node_modules/dependency/README.md",
      "lib/vendor/reference/README.md",
      "artifacts/run-calculator/.output/README.md",
      "packages/example/third_party/reference/README.md",
      ".agents/skills/example/SKILL.md",
      "docs/guide.json",
    ]),
    [
      "README.md",
      "SOURCE.md",
      "replit.md",
      "docs/guide.md",
      "docs/testing/review.md",
      "artifacts/run-calculator/README.md",
      "artifacts/api-server/src/routes/README.md",
      "packages/example/README.md",
      "lib/db/dev/README.md",
    ],
  );
});

test("validates existing local links and package scripts from a project guide", (t) => {
  const data = fixture(t);
  const errors = validatePath(
    data,
    "docs/guide.md",
    [
      "# Guide",
      "Read [the skill guide](../.agents/skills/example/SKILL.md).",
      "The pnpm workspace uses version 10.26.1.",
      "Run `pnpm --filter @workspace/example run test`.",
    ].join("\n"),
  );
  assert.deepEqual(errors, []);
});

test("reports missing local paths and package scripts from a project guide", (t) => {
  const data = fixture(t);
  const errors = validatePath(
    data,
    "docs/guide.md",
    [
      "See [the old guide](missing.md).",
      "Run `pnpm --filter @workspace/example run test:gone`.",
    ].join("\n"),
  );
  assert.equal(errors.length, 2);
  assert.match(errors[0].message, /missing path/);
  assert.match(errors[1].message, /missing package script "test:gone"/);
});

test("accepts existing local Markdown links and scripts in the selected workspace package", (t) => {
  const data = fixture(t);
  const errors = validate(
    data,
    [
      "# Example",
      "Read [the guide](../../../docs/guide.md#overview).",
      "Run `bash scripts/src/run-project-pnpm.sh --filter @workspace/example test`.",
      "Run `pnpm --filter @workspace/example run test`.",
      "Run `pnpm --filter @workspace/example exec node --version`.",
    ].join("\n"),
  );
  assert.deepEqual(errors, []);
});

test("reports missing package filters for script and exec commands", (t) => {
  const data = fixture(t);
  const errors = validate(
    data,
    [
      "Run `pnpm --filter @workspace/missing run test`.",
      "Run `pnpm --filter @workspace/missing exec node --version`.",
    ].join("\n"),
  );

  assert.equal(errors.length, 2);
  assert.match(errors[0].message, /unknown package "@workspace\/missing"/);
  assert.match(
    errors[1].message,
    /unknown workspace package filter "@workspace\/missing"/,
  );
});

test("reports missing local paths and package scripts", (t) => {
  const data = fixture(t);
  const errors = validate(
    data,
    [
      "See [the old guide](../../../docs/missing.md).",
      "Run `pnpm --filter @workspace/example run test:gone`.",
    ].join("\n"),
  );
  assert.equal(errors.length, 2);
  assert.match(errors[0].message, /missing path/);
  assert.match(errors[1].message, /missing package script "test:gone"/);
});

test("rejects .local references even when the target happens to exist", (t) => {
  const data = fixture(t);
  const privatePath = path.join(data.rootDir, ".local/tasks/task.md");
  fs.mkdirSync(path.dirname(privatePath), { recursive: true });
  fs.writeFileSync(privatePath, "Local-only task details.");

  const errors = validate(
    data,
    "See [the local task](../../../.local/tasks/task.md).",
  );
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /unsupported \.local\//);
});

test("checks the root package when a guide runs a root script", (t) => {
  const data = fixture(t);
  const errors = validate(data, "Run `pnpm run check:guides`.");
  assert.deepEqual(errors, []);
});
