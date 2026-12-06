import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import {
  browserSpecSyntaxErrors,
  browserSpecManagerDefaultsErrors,
  configuredBrowserSpecFiles,
  PLAYWRIGHT_PREFLIGHT_IGNORED_SPEC_FILES,
  validateBrowserSpecSyntaxDirectory,
  validateBrowserSpecSyntaxSet,
} from "../e2e/validate-browser-spec-syntax";

const SPEC_FILE = path.resolve(
  __dirname,
  "../e2e/recipe-refresh-start-freeze.spec.ts",
);

describe("recipe-refresh browser spec syntax validation", () => {
  it("accepts the checked-in spec before database setup", () => {
    const source = fs.readFileSync(SPEC_FILE, "utf8");
    expect(browserSpecSyntaxErrors(source, path.basename(SPEC_FILE))).toEqual([]);
  });

  it("reports truncated or unbalanced syntax directly", () => {
    expect(
      browserSpecSyntaxErrors(
        "test('truncated', async () => {\n  await page.goto('/');",
        "recipe-refresh-start-freeze.spec.ts",
      ).some((error) => error.includes("'}' expected")),
    ).toBe(true);
  });

  it("reports every malformed-spec error before setup with exact parser locations", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "malformed-browser-spec-"),
    );
    const fixture = path.join(directory, "malformed-browser-fixture.spec.ts");
    fs.writeFileSync(
      fixture,
      "test('malformed', () => {\n  const first = ;\n  const second = ;\n});\n",
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxSet([pathToFileURL(fixture)]),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- malformed-browser-fixture.spec.ts:2:17: Expression expected.\n" +
          "- malformed-browser-fixture.spec.ts:3:18: Expression expected.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps the parser location accurate after Unicode text", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "unicode-browser-spec-"),
    );
    const fixture = path.join(directory, "unicode-browser-fixture.spec.ts");
    fs.writeFileSync(
      fixture,
      'test("unicode 🍕", () => { const note = "café 🍕"; const value = ; });\n',
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxSet([pathToFileURL(fixture)]),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- unicode-browser-fixture.spec.ts:1:66: Expression expected.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("keeps parser locations accurate after Unicode text with CRLF line endings", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "crlf-unicode-browser-spec-"),
    );
    const fixture = path.join(directory, "crlf-unicode-browser-fixture.spec.ts");
    fs.writeFileSync(
      fixture,
      'test("CRLF", () => {\r\n  const note = "🍕"; const value = ;\r\n});\r\n',
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxSet([pathToFileURL(fixture)]),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- crlf-unicode-browser-fixture.spec.ts:2:36: Expression expected.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports syntax errors from every malformed spec in a directory", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "malformed-browser-spec-directory-"),
    );
    const firstFixture = path.join(directory, "first-malformed.spec.ts");
    const secondFixture = path.join(directory, "second-malformed.spec.ts");
    fs.writeFileSync(
      firstFixture,
      "test('first', () => {\n  const first = ;\n  const second = ;\n});\n",
    );
    fs.writeFileSync(
      secondFixture,
      "test('second', () => {\n  const third = ;\n  const fourth = ;\n});\n",
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxDirectory(
          pathToFileURL(`${directory}${path.sep}`),
        ),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- first-malformed.spec.ts:2:17: Expression expected.\n" +
          "- first-malformed.spec.ts:3:18: Expression expected.\n" +
          "- second-malformed.spec.ts:2:17: Expression expected.\n" +
          "- second-malformed.spec.ts:3:18: Expression expected.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("skips intentionally ignored malformed specs but reports other malformed specs", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "ignored-malformed-browser-spec-"),
    );
    const ignoredFixture = path.join(
      directory,
      PLAYWRIGHT_PREFLIGHT_IGNORED_SPEC_FILES[0],
    );
    const malformedFixture = path.join(directory, "other-malformed.spec.ts");
    fs.writeFileSync(
      ignoredFixture,
      "test('ignored malformed', () => {\n  const ignored = ;\n});\n",
    );
    fs.writeFileSync(
      malformedFixture,
      "test('reported malformed', () => {\n  const first = ;\n  const second = ;\n});\n",
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxDirectory(
          pathToFileURL(`${directory}${path.sep}`),
          PLAYWRIGHT_PREFLIGHT_IGNORED_SPEC_FILES,
        ),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- other-malformed.spec.ts:2:17: Expression expected.\n" +
          "- other-malformed.spec.ts:3:18: Expression expected.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports every malformed nested spec in stable relative-path order", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "malformed-nested-browser-spec-"),
    );
    const laterDirectory = path.join(directory, "nested", "z-last");
    const earlierDirectory = path.join(directory, "nested", "a-first");
    fs.mkdirSync(laterDirectory, { recursive: true });
    fs.mkdirSync(earlierDirectory, { recursive: true });
    // Write the later relative path first to ensure discovery order is not
    // mistaken for the validator's stable sorted output.
    fs.writeFileSync(
      path.join(laterDirectory, "release-webkit-smoke.spec.ts"),
      "test('later malformed', () => {\n  const value = ;\n  const next = ;\n});\n",
    );
    fs.writeFileSync(
      path.join(earlierDirectory, "ordinary-malformed.spec.ts"),
      "test('earlier malformed', () => {\n  const first = ;\n  const second = ;\n});\n",
    );
    fs.writeFileSync(
      path.join(directory, "release-webkit-smoke.spec.ts"),
      "const intentionallyIgnored = ;\n",
    );
    fs.writeFileSync(
      path.join(laterDirectory, "nested-helper.ts"),
      "const helper = ;\n",
    );
    const dependencyDirectory = path.join(directory, "node_modules", "fixture");
    fs.mkdirSync(dependencyDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(dependencyDirectory, "dependency-malformed.spec.ts"),
      "const dependency = ;\n",
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxDirectory(
          pathToFileURL(`${directory}${path.sep}`),
          PLAYWRIGHT_PREFLIGHT_IGNORED_SPEC_FILES,
        ),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- nested/a-first/ordinary-malformed.spec.ts:2:17: Expression expected.\n" +
          "- nested/a-first/ordinary-malformed.spec.ts:3:18: Expression expected.\n" +
          "- nested/z-last/release-webkit-smoke.spec.ts:2:17: Expression expected.\n" +
          "- nested/z-last/release-webkit-smoke.spec.ts:3:16: Expression expected.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("discovers the configured browser-spec set", () => {
    expect(
      configuredBrowserSpecFiles().some(
        (fileUrl) =>
          fileURLToPath(fileUrl) === SPEC_FILE,
      ),
    ).toBe(true);
  });

  it("reports missing files with the existing concise error format", () => {
    const missingFile = pathToFileURL(
      path.join(__dirname, "../e2e/missing-browser-spec.spec.ts"),
    );
    expect(() =>
      validateBrowserSpecSyntaxSet([
        missingFile,
      ]),
    ).toThrow(
      "Browser spec syntax validation failed before database setup:\n" +
        "- unable to read missing-browser-spec.spec.ts.",
    );
  });
});

describe("browser default-manager fixture preflight", () => {
  const historical = [
    "manage-staff", "manage-inventory", "edit-production-rules",
    "approve-password-resets", "review-incidents", "use-ai-tools",
    "manage-factory-settings", "manage-profiles",
  ];
  const literal = JSON.stringify(historical);

  it.each([
    `const MANAGER_CAPABILITIES = ${literal};`,
    `const MANAGER_CAPABILITIES = ${JSON.stringify([...historical, "manage-qc"])};`,
    `await db.query("UPDATE roles SET capabilities = $1::jsonb WHERE name = 'manager'", [JSON.stringify(${literal})]);`,
  ])("rejects copied default-role baselines before setup: %s", (source) => {
    expect(browserSpecManagerDefaultsErrors(source, "fixture.spec.ts")).toEqual([
      expect.stringContaining("fixture.spec.ts:1: copied default-manager capabilities"),
    ]);
  });

  it.each([
    "const MANAGER_CAPABILITIES = DEFAULT_MANAGER_CAPABILITIES;",
    `await db.query("UPDATE roles SET capabilities = $1::jsonb WHERE name = 'manager'", [JSON.stringify([])]);`,
    `await db.query("UPDATE roles SET capabilities = $1::jsonb WHERE name = 'manager'", [JSON.stringify(DEFAULT_MANAGER_CAPABILITIES.filter(cap => cap !== "manage-qc"))]);`,
    `await db.query("UPDATE roles SET capabilities = $1::jsonb WHERE name = $2", [JSON.stringify(${literal}), "owned-test-role"]);`,
    `const unrelatedValues = ${literal};`,
  ])("preserves canonical defaults and intentional restrictions: %s", (source) => {
    expect(browserSpecManagerDefaultsErrors(source, "fixture.spec.ts")).toEqual([]);
  });

  it("wires the role-copy guard into the existing pre-database validator", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "manager-fixture-"));
    try {
      const fixture = path.join(directory, "copied-manager.spec.ts");
      fs.writeFileSync(fixture, `const MANAGER_CAPABILITIES = ${literal};`);
      expect(() =>
        validateBrowserSpecSyntaxSet([pathToFileURL(fixture)]),
      ).toThrow("copied default-manager capabilities");
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });

  it("reports copied manager defaults with nested paths and source lines", () => {
    const directory = fs.mkdtempSync(
      path.join(os.tmpdir(), "nested-manager-fixture-"),
    );
    const nestedDirectory = path.join(directory, "nested", "fixtures");
    fs.mkdirSync(nestedDirectory, { recursive: true });
    fs.writeFileSync(
      path.join(nestedDirectory, "copied-manager.spec.ts"),
      `test("copied manager", () => {\n  const MANAGER_CAPABILITIES = ${literal};\n});\n`,
    );

    try {
      expect(() =>
        validateBrowserSpecSyntaxDirectory(
          pathToFileURL(`${directory}${path.sep}`),
        ),
      ).toThrow(
        "Browser spec syntax validation failed before database setup:\n" +
          "- nested/fixtures/copied-manager.spec.ts:2: copied default-manager capabilities; " +
          "use DEFAULT_MANAGER_CAPABILITIES. Express intentional access " +
          "restrictions explicitly rather than copying the old default role.",
      );
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  });
});
