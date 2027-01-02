import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("../../", import.meta.url);
const packageJson = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));
const workspace = readFileSync(new URL("pnpm-workspace.yaml", root), "utf8");
const lockfile = readFileSync(new URL("pnpm-lock.yaml", root), "utf8");

function readRootMapping(source, name) {
  const lines = source.split(/\r?\n/u);
  const mappingIndex = lines.findIndex((line) => line === `${name}:`);
  assert.notEqual(mappingIndex, -1, `Missing root ${name} mapping`);

  const entries = new Map();
  for (let index = mappingIndex + 1; index < lines.length; index += 1) {
    const line = lines[index];
    if (!line.trim() || line.trimStart().startsWith("#")) continue;
    if (!line.startsWith("  ")) break;

    const match = line.match(/^  (.+?):\s+(.+)$/u);
    assert.ok(match, `Unsupported ${name} entry: ${line}`);
    const key = parseScalar(match[1]);
    assert.ok(!entries.has(key), `Duplicate ${name} entry: ${key}`);
    entries.set(key, parseScalar(match[2]));
  }
  return entries;
}

function parseScalar(value) {
  if (value.startsWith('"') && value.endsWith('"')) return JSON.parse(value);
  if (value.startsWith("'") && value.endsWith("'")) {
    return value.slice(1, -1).replaceAll("''", "'");
  }
  return value;
}

function assertOverrideSourcesAligned(packageManifest, workspaceYaml, lockfileYaml) {
  assert.equal(
    packageManifest.pnpm?.overrides,
    undefined,
    "Remove package.json pnpm.overrides; it shadows pnpm-workspace.yaml overrides.",
  );

  const workspaceOverrides = readRootMapping(workspaceYaml, "overrides");
  const workspaceCatalog = readRootMapping(workspaceYaml, "catalog");
  const lockfileOverrides = readRootMapping(lockfileYaml, "overrides");
  assert.ok(workspaceOverrides.size > 0, "pnpm-workspace.yaml must define the workspace overrides.");
  for (const [name, value] of workspaceOverrides) {
    if (value === "catalog:") {
      assert.ok(workspaceCatalog.has(name), `Missing catalog entry for ${name} override.`);
      workspaceOverrides.set(name, workspaceCatalog.get(name));
    }
  }
  assert.deepEqual(
    lockfileOverrides,
    workspaceOverrides,
    "pnpm-lock.yaml overrides must match pnpm-workspace.yaml exactly.",
  );
}

test("pnpm override pins have one source and are present in the lockfile", () => {
  assertOverrideSourcesAligned(packageJson, workspace, lockfile);
});

test("override guard rejects a duplicate source and lockfile drift", () => {
  assert.throws(
    () => assertOverrideSourcesAligned(
      { ...packageJson, pnpm: { overrides: { "postcss-selector-parser": ">=7.1.8" } } },
      workspace,
      lockfile,
    ),
    /Remove package\.json pnpm\.overrides/u,
  );

  assert.throws(
    () => assertOverrideSourcesAligned(
      packageJson,
      workspace,
      lockfile.replace("  adm-zip: 0.6.1", "  adm-zip: 0.6.0"),
    ),
    /pnpm-lock\.yaml overrides must match/u,
  );
});
