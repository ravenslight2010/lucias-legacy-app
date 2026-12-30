import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const workspaceRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);
const sourceExtension = /\.[cm]?[jt]sx?$/;
const ignoredDirectories = new Set([
  ".cache",
  ".git",
  ".local",
  "attached_assets",
  "generated-artifacts",
  "node_modules",
]);
const importSpecifier =
  /(?:\bfrom\s*|\bimport\s*(?:\(\s*)?|\brequire\s*\(\s*)["'](typescript(?:\/[^"']*)?)["']/g;
const supportedImports = new Set([
  "typescript/unstable/ast",
  "typescript/unstable/sync",
]);
const normalizePath = (value) => value.replaceAll("\\", "/");

export function sourceFiles(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      return ignoredDirectories.has(entry.name)
        ? []
        : sourceFiles(path.join(directory, entry.name));
    }
    return entry.isFile() && sourceExtension.test(entry.name)
      ? [path.join(directory, entry.name)]
      : [];
  });
}

export function checkTypeScriptApiBoundary({ root = workspaceRoot } = {}) {
  const files = sourceFiles(root);
  const unsupported = files.flatMap((filePath) => {
    const source = fs.readFileSync(filePath, "utf8");
    return [...source.matchAll(importSpecifier)]
      .map((match) => match[1])
      .filter((specifier) => !supportedImports.has(specifier))
      .map((specifier) => ({
        filePath: normalizePath(path.relative(root, filePath)),
        specifier,
      }));
  });

  if (unsupported.length > 0) {
    throw new Error(
      [
        "Unsupported TypeScript API imports; use only typescript/unstable/ast or typescript/unstable/sync:",
        ...unsupported.map(({ filePath, specifier }) => `- ${filePath}: ${specifier}`),
      ].join("\n"),
    );
  }

  return { checkedFiles: files.length, unsupportedImports: 0 };
}

if (
  process.argv[1] &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1])
) {
  const result = checkTypeScriptApiBoundary();
  console.log(
    `TypeScript API boundary: ${result.checkedFiles} source files checked; unsupported imports: 0`,
  );
}
