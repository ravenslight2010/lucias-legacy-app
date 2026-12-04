import { readdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

// Workspace packages export TypeScript source, but their project references
// still require declaration outputs before the API/web no-emit checks.
const root = fileURLToPath(new URL("../../", import.meta.url));
const projects = readdirSync(path.join(root, "lib"), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => path.join("lib", entry.name, "tsconfig.json"))
  .filter((config) => existsSync(path.join(root, config)))
  .sort();
if (projects.length === 0) throw new Error("No workspace TypeScript projects found.");
const result = spawnSync(process.execPath, [
  path.join(root, "node_modules/typescript/bin/tsc"), "--build", ...projects,
], { cwd: root, stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
