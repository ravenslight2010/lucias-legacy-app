import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { API } from "typescript/unstable/sync";

const temporaryRoot = fs.mkdtempSync(
  path.join(os.tmpdir(), "calculator-typescript7-source-"),
);
const api = new API({ cwd: process.cwd() });
const sourceCache = new Map();
let sourceSequence = 0;

export function parseTypeScriptSource(source, fileName) {
  const extension = path.extname(fileName) || ".ts";
  const cacheKey = `${extension}\0${source}`;
  const cached = sourceCache.get(cacheKey);
  if (cached) return cached;

  const sourcePath = path.join(
    temporaryRoot,
    `source-${++sourceSequence}${extension}`,
  );
  fs.writeFileSync(sourcePath, source);

  const snapshot = api.updateSnapshot({ openFiles: [sourcePath] });
  const project = snapshot.getDefaultProjectForFile(sourcePath);
  if (!project) {
    throw new Error(`TypeScript 7 did not create a project for "${fileName}".`);
  }
  const sourceFile = project.program.getSourceFile(sourcePath);
  if (!sourceFile) {
    throw new Error(`TypeScript 7 did not parse "${fileName}".`);
  }

  const result = {
    sourceFile,
    diagnostics: project.program.getSyntacticDiagnostics(sourcePath),
  };
  sourceCache.set(cacheKey, result);
  return result;
}

function cleanup() {
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}

process.once("exit", cleanup);
