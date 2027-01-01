import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { playwrightCliInvocation } from "./playwright-cli.mjs";
import { ciShardArguments } from "./webkit-shard-selection.mjs";
import {
  buildChromiumShardLists,
  chromiumShardDiscoveryEnvironment,
  CHROMIUM_SHARD_COUNT,
} from "./chromium-shard-selection.mjs";

const calculatorRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const engineArguments = process.argv.slice(2);
if (
  engineArguments.length > 1 ||
  (engineArguments.length === 1 && !/^--engine=(?:chromium|webkit)$/u.test(engineArguments[0]))
) {
  throw new Error("Use only --engine=chromium or --engine=webkit.");
}
const requestedEngine = engineArguments[0]?.slice("--engine=".length);
const engine = requestedEngine
  ?? (process.env.CI_BROWSER_ENGINE === "webkit" ? "webkit" : "chromium");
const config = engine === "webkit"
  ? "playwright.webkit-ci.config.ts"
  : "playwright.ci.config.ts";
const shardCount = CHROMIUM_SHARD_COUNT;
const shardEnvironment = chromiumShardDiscoveryEnvironment(process.env);
const contractPath = resolve(
  calculatorRoot,
  "../../scripts/src/full-browser-case-contract.mts",
);
const contractSource = readFileSync(contractPath, "utf8");
function readIdentityArray(name) {
  const contractBlock = contractSource.match(
    new RegExp(`export const ${name}:\\s*readonly string\\[\\]\\s*=\\s*\\[([\\s\\S]*?)\\n\\];`, "u"),
  );
  assert.ok(contractBlock, `Unable to read ${name} from the reviewed browser identity contract`);
  return [...contractBlock[1].matchAll(/^\s*"(.+)",?$/gmu)]
    .map((match) => match[1]);
}

const expectedIdentities = [
  ...readIdentityArray("FULL_BROWSER_EXPECTED_CASE_IDENTITIES"),
  ...readIdentityArray("FULL_BROWSER_CI_ONLY_CASE_IDENTITIES"),
];
assert.ok(expectedIdentities.length > 0, "The reviewed browser identity contract is empty");
assert.equal(
  new Set(expectedIdentities).size,
  expectedIdentities.length,
  "The reviewed browser identity contract contains duplicates",
);

function discoverTests(extraArgs = [], configName = config) {
  const invocation = playwrightCliInvocation(calculatorRoot, [
    "test", "--list", "--reporter=list", "--config", configName, ...extraArgs,
  ]);
  const result = spawnSync(
    invocation.command,
    invocation.args,
    {
      cwd: calculatorRoot,
      env: shardEnvironment,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );

  if (result.error || result.status !== 0) {
    const detail = [result.error?.message, result.stdout, result.stderr]
      .filter(Boolean)
      .join("\n");
    throw new Error(`Playwright test discovery failed:\n${detail}`);
  }

  const tests = [];
  for (const line of result.stdout.split(/\r?\n/u)) {
    const match = line.match(/^\s+\[([^\]]+)\] › (.+\.spec\.ts):(\d+):(\d+) › (.+)$/u);
    if (!match) continue;
    tests.push(`artifacts/run-calculator/e2e/${match[2]} :: ${match[5]}`);
  }

  assert.ok(tests.length > 0, "Playwright discovery returned no test identities");
  return tests;
}

function countIdentities(identities) {
  const counts = new Map();
  for (const identity of identities) {
    counts.set(identity, (counts.get(identity) ?? 0) + 1);
  }
  return counts;
}

function differences(expected, actual) {
  const missing = [];
  const duplicated = [];
  const unexpected = [];

  for (const [identity, count] of expected) {
    const actualCount = actual.get(identity) ?? 0;
    if (actualCount === 0) missing.push(identity);
    if (actualCount > 1) duplicated.push(`${identity} (found ${actualCount} times)`);
  }
  for (const identity of actual.keys()) {
    if (!expected.has(identity)) unexpected.push(identity);
  }

  return { missing, duplicated, unexpected };
}

const discoveredTests = discoverTests();
const expectedTests = countIdentities(expectedIdentities);
const discoveredIdentities = countIdentities(discoveredTests);
const inventoryMismatch = differences(expectedTests, discoveredIdentities);
const duplicateDiscovered = [...discoveredIdentities]
  .filter(([, count]) => count > 1)
  .map(([identity, count]) => `${identity} (found ${count} times)`);
if (
  inventoryMismatch.missing.length > 0 ||
  inventoryMismatch.unexpected.length > 0 ||
  duplicateDiscovered.length > 0
) {
  const sections = [
    ["missing from the discovered inventory", inventoryMismatch.missing],
    ["unexpected in the discovered inventory", inventoryMismatch.unexpected],
    ["duplicate discovered identities", duplicateDiscovered],
  ].filter(([, values]) => values.length > 0)
    .map(([label, values]) => `${label}:\n${values.map((value) => `  ${value}`).join("\n")}`);
  throw new Error(
    `${engine === "webkit" ? "WebKit" : "Chromium"} full-browser inventory mismatch:\n${sections.join("\n")}`,
  );
}

if (engine === "chromium") {
  const releaseExpectedTests = countIdentities(
    readIdentityArray("FULL_BROWSER_EXPECTED_CASE_IDENTITIES"),
  );
  const releaseDiscoveredTests = countIdentities(
    discoverTests(["--reporter=list"], "playwright.config.ts"),
  );
  const releaseMismatch = differences(releaseExpectedTests, releaseDiscoveredTests);
  const releaseDuplicates = [...releaseDiscoveredTests]
    .filter(([, count]) => count > 1)
    .map(([identity, count]) => `${identity} (found ${count} times)`);
  if (
    releaseMismatch.missing.length > 0 ||
    releaseMismatch.unexpected.length > 0 ||
    releaseDuplicates.length > 0
  ) {
    const sections = [
      ["missing from the reviewed release contract", releaseMismatch.missing],
      ["unexpected in the release inventory", releaseMismatch.unexpected],
      ["duplicate release identities", releaseDuplicates],
    ].filter(([, values]) => values.length > 0)
      .map(([label, values]) => `${label}:\n${values.map((value) => `  ${value}`).join("\n")}`);
    throw new Error(`Chromium release inventory mismatch:\n${sections.join("\n")}`);
  }
}

const selections = engine === "webkit"
  ? Array.from({ length: shardCount }, (_, index) => {
    const shard = `${index + 1}/${shardCount}`;
    return {
      shard,
      args: ciShardArguments({ engine, shard, calculatorRoot }),
    };
  })
  : buildChromiumShardLists({
    calculatorRoot,
    allTests: discoveredTests,
    env: shardEnvironment,
  });
const shardTests = [];
const shardCounts = [];
const shardFiles = [];

for (const selection of selections) {
  const discovered = discoverTests(selection.args);
  shardCounts.push(discovered.length);
  shardFiles.push(new Set(
    discovered.map((identity) => identity.match(/\/([^/]+\.spec\.ts) ::/u)?.[1])
      .filter(Boolean),
  ));
  shardTests.push(...discovered);
}

const actualTests = countIdentities(shardTests);
const mismatch = differences(expectedTests, actualTests);
const duplicateExpected = [...expectedTests].filter(([, count]) => count > 1);

if (
  mismatch.missing.length > 0 ||
  mismatch.duplicated.length > 0 ||
  mismatch.unexpected.length > 0 ||
  duplicateExpected.length > 0
) {
  const sections = [
    ["missing from shards", mismatch.missing],
    ["duplicated across shards", mismatch.duplicated],
    ["unexpected in shards", mismatch.unexpected],
    ["duplicate identities in the full suite", duplicateExpected.map(([identity]) => identity)],
  ].filter(([, values]) => values.length > 0)
    .map(([label, values]) => `${label}:\n${values.map((value) => `  ${value}`).join("\n")}`);
  throw new Error(`${engine === "webkit" ? "WebKit" : "Chromium"} shard inventory mismatch:\n${sections.join("\n")}`);
}

const mixPlanShardCount = shardFiles.filter((files) => files.has("mix-plan.spec.ts")).length;
const isBuiltinWebkitCalibration = engine === "webkit" &&
  (process.env.CI_WEBKIT_SHARD_STRATEGY ?? "builtin") === "builtin";
if (engine === "chromium" || !isBuiltinWebkitCalibration) {
  assert.ok(
    mixPlanShardCount >= 3,
    `The measured Mix Plan hotspot must run in at least three shards; found ${mixPlanShardCount}.`,
  );
}

console.log(
  `${engine === "webkit" ? "Playwright WebKit" : "Chromium"} shard inventory: ${expectedTests.size} identities (${shardTests.length} total occurrences); ` +
  `each test appears exactly once across ${shardCount} shards. ` +
  `Shard counts: ${shardCounts.map((count, index) => `${index + 1}=${count}`).join(", ")}. ` +
  `Mix Plan is distributed across ${mixPlanShardCount} shards.`,
);
