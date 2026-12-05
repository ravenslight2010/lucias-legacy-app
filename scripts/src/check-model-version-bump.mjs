// V1's omitted shell guard adapted to the archive's shared parse-version constant.
// Reads source text, never imports the AI adapter or makes model calls.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const filenames = {
  models: "lib/integrations-openai-ai-server/src/models.ts",
  prompt: "artifacts/api-server/src/routes/aiParseSpecSheet.ts",
  sanitizer: "lib/spec-import/src/index.ts",
  client: "artifacts/run-calculator/src/specImport.ts",
};
const printer = ts.createPrinter({ removeComments: true });
function parse(text) {
  return ts.createSourceFile("source.ts", text, ts.ScriptTarget.Latest, true);
}
function normalized(text, ignoreFallback = false) {
  const file = parse(text);
  const statements = file.statements.filter(node => !(ignoreFallback && ts.isVariableStatement(node)
    && node.declarationList.declarations.length === 1
    && node.declarationList.declarations[0].name.getText(file) === "MODEL_FALLBACKS"));
  return statements.map(node => printer.printNode(ts.EmitHint.Unspecified, node, file)).join("\n");
}
function initializer(text, name) {
  for (const statement of parse(text).statements) {
    if (!ts.isVariableStatement(statement)) continue;
    const value = statement.declarationList.declarations.find(declaration =>
      ts.isIdentifier(declaration.name) && declaration.name.text === name)?.initializer;
    if (value) return value;
  }
}
function version(files) {
  let value = initializer(files.client, "SPEC_PARSE_VERSION");
  if (value && ts.isIdentifier(value) && value.text === "SPEC_IMPORT_PARSE_VERSION") {
    value = initializer(files.sanitizer, "SPEC_IMPORT_PARSE_VERSION");
  }
  return value && (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) ? value.text : null;
}
export function checkModelVersionBump(before, after) {
  const changed = ["models", "prompt", "sanitizer"].filter(key =>
    normalized(before[key], key === "models") !== normalized(after[key], key === "models"));
  const baseVersion = version(before);
  const targetVersion = version(after);
  return {
    status: !changed.length || (targetVersion !== null && targetVersion !== baseVersion) ? "pass" : "fail",
    changed, baseVersion, targetVersion,
  };
}
export function checkRevisions(directory, base, target) {
  // Invalid revisions are errors, not an implicit successful first-commit skip.
  for (const revision of [base, target]) {
    if (!revision || revision.startsWith("-")) throw new Error("Explicit Git revisions are required");
    execFileSync("git", ["-C", directory, "rev-parse", "--verify", `${revision}^{commit}`], { stdio: "pipe" });
  }
  const read = revision => Object.fromEntries(Object.entries(filenames).map(([key, filename]) => [
    key, execFileSync("git", ["-C", directory, "show", `${revision}:${filename}`], { encoding: "utf8", stdio: "pipe" }),
  ]));
  return checkModelVersionBump(read(base), read(target));
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = checkRevisions(path.resolve(import.meta.dirname, "../.."), process.argv[2], process.argv[3]);
    console.log(JSON.stringify(result));
    if (result.status !== "pass") process.exitCode = 1;
  } catch {
    console.error("Parse-version check blocked: provide two readable revisions with the importer source files.");
    process.exitCode = 1;
  }
}
