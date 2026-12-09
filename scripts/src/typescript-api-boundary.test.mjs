import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, test } from "node:test";
import { checkTypeScriptApiBoundary } from "./typescript-api-boundary.mjs";

const temporaryDirectories = [];
const typeScriptPackage = `type${"script"}`;
const legacyImport = `import ts from "${typeScriptPackage}";`;

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function fixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "typescript-api-boundary-"));
  temporaryDirectories.push(root);

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(root, relativePath);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, contents);
  }

  return root;
}

for (const [name, source] of [
  ["root static import", `import * as ts from "${typeScriptPackage}";`],
  ["side-effect import", `import "${typeScriptPackage}";`],
  ["root dynamic import", `const ts = await import("${typeScriptPackage}");`],
  ["root CommonJS require", `const ts = require("${typeScriptPackage}");`],
  [
    "legacy subpath",
    `import ts from "${typeScriptPackage}/lib/typescript.js";`,
  ],
  [
    "TypeScript import assignment",
    `import ts = require("${typeScriptPackage}");`,
  ],
  [
    "unsupported TypeScript subpath",
    `export * from "${typeScriptPackage}/tsc";`,
  ],
]) {
  test(`rejects ${name}`, () => {
    const root = fixture({ "src/consumer.ts": source });

    assert.throws(
      () => checkTypeScriptApiBoundary({ root }),
      (error) => {
        assert.match(error.message, /Unsupported TypeScript API imports/);
        assert.match(error.message, /- src\/consumer\.ts: typescript/);
        return true;
      },
    );
  });
}

test("accepts the supported TypeScript 7 AST and sync APIs", () => {
  const root = fixture({
    "src/ast.ts": `import * as ts from "typescript/unstable/ast";`,
    "src/sync.mjs": `import { API } from "typescript/unstable/sync";`,
    "src/reexport.ts": `export { API } from "typescript/unstable/sync";`,
  });

  assert.deepEqual(checkTypeScriptApiBoundary({ root }), {
    checkedFiles: 3,
    unsupportedImports: 0,
  });
});

test("ignores dependencies, VCS data, and local snapshots", () => {
  const root = fixture({
    "node_modules/dependency/index.js": legacyImport,
    ".git/hooks/example.ts": legacyImport,
    ".local/old-worktree/src/consumer.ts": legacyImport,
    "src/consumer.ts": `import * as ts from "typescript/unstable/ast";`,
  });

  assert.deepEqual(checkTypeScriptApiBoundary({ root }), {
    checkedFiles: 1,
    unsupportedImports: 0,
  });
});
