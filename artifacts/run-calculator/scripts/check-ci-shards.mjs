import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const calculatorRoot = resolve(fileURLToPath(new URL("..", import.meta.url)));
const playwrightCli = resolve(calculatorRoot, "node_modules/.bin/playwright");
const config = "playwright.ci.config.ts";
const shardCount = 4;
const defaultShardWeights = "19:3:14:14";

function discoverTests(extraArgs = []) {
  const result = spawnSync(
    playwrightCli,
    ["test", "--list", "--config", config, ...extraArgs],
    {
      cwd: calculatorRoot,
      env: {
        ...process.env,
        PWTEST_SHARD_WEIGHTS: process.env.PWTEST_SHARD_WEIGHTS || defaultShardWeights,
      },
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
  for (const line of result.stdout.split(/\r?\n/)) {
    const match = line.match(/^\s+\[([^\]]+)\] › (.+):(\d+):(\d+) › (.+)$/u);
    if (!match) continue;
    tests.push(`${match[1]} :: ${match[2]}:${match[3]}:${match[4]} :: ${match[5]}`);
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

const expectedTests = countIdentities(discoverTests());
const shardTests = [];
const shardCounts = [];
const shardFiles = [];

for (let shard = 1; shard <= shardCount; shard += 1) {
  const discovered = discoverTests(["--shard", `${shard}/${shardCount}`]);
  shardCounts.push(discovered.length);
  shardFiles.push(new Set(
    discovered.map((identity) => identity.match(/ :: ([^:]+\.spec\.ts):/u)?.[1])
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
  throw new Error(`Chromium shard inventory mismatch:\n${sections.join("\n")}`);
}

const mixPlanShardCount = shardFiles.filter((files) => files.has("mix-plan.spec.ts")).length;
assert.ok(
  mixPlanShardCount >= 3,
  `The measured Mix Plan hotspot must run in at least three shards; found ${mixPlanShardCount}.`,
);

console.log(
  `Chromium shard inventory: ${expectedTests.size} identities (${shardTests.length} total occurrences); ` +
  `each test appears exactly once across ${shardCount} shards. ` +
  `Shard counts: ${shardCounts.map((count, index) => `${index + 1}=${count}`).join(", ")}. ` +
  `Mix Plan is distributed across ${mixPlanShardCount} shards.`,
);
