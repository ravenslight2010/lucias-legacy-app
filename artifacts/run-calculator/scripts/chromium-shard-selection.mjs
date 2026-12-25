import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { playwrightTestList } from "./webkit-shard-calibration.mjs";
import { playwrightCliInvocation } from "./playwright-cli.mjs";

export const CHROMIUM_SHARD_COUNT = 4;
export const MIX_PLAN_SPEC =
  "artifacts/run-calculator/e2e/mix-plan.spec.ts";

const defaultRoot = fileURLToPath(new URL("..", import.meta.url));
const defaultShardDirectory = "test-results/chromium-shard-lists";
export const DEFAULT_CHROMIUM_SHARD_WEIGHTS = "19:3:14:14";

export function chromiumShardDiscoveryEnvironment(environment = process.env) {
  const result = { ...environment };
  if (!result.PWTEST_SHARD_WEIGHTS) {
    result.PWTEST_SHARD_WEIGHTS = DEFAULT_CHROMIUM_SHARD_WEIGHTS;
  }
  return result;
}

function parseContractIdentities(contractSource, name) {
  const block = contractSource.match(
    new RegExp(
      `export const ${name}:\\s*readonly string\\[\\]\\s*=\\s*\\[([\\s\\S]*?)\\n\\];`,
      "u",
    ),
  );
  assert.ok(block, `Unable to read ${name} from the reviewed browser identity contract`);
  return [...block[1].matchAll(/^\s*("(?:[^"\\]|\\.)*"),?$/gmu)]
    .map((match) => JSON.parse(match[1]));
}

export function reviewedChromiumIdentities(calculatorRoot = defaultRoot) {
  const contractPath = resolve(
    calculatorRoot,
    "../../scripts/src/full-browser-case-contract.mts",
  );
  const source = readFileSync(contractPath, "utf8");
  return [
    ...parseContractIdentities(source, "FULL_BROWSER_EXPECTED_CASE_IDENTITIES"),
    ...parseContractIdentities(source, "FULL_BROWSER_CI_ONLY_CASE_IDENTITIES"),
  ];
}

function validateIdentityList(identities, label) {
  assert.ok(Array.isArray(identities), `${label} must be an array`);
  assert.ok(identities.length > 0, `${label} must not be empty`);
  assert.equal(
    new Set(identities).size,
    identities.length,
    `${label} must not contain duplicate identities`,
  );
  for (const identity of identities) {
    assert.match(
      identity,
      /^artifacts\/run-calculator\/e2e\/[^:]+\.spec\.ts :: .+$/u,
      `${label} contains an invalid identity: ${identity}`,
    );
  }
}

/**
 * Preserve Playwright's normal file-level assignment except for the
 * independently seeded Mix Plan cases. That suite is parallel-safe, but
 * Playwright otherwise keeps its cases together in one file-level shard.
 */
export function planChromiumShardTests({
  allTests,
  baseShards,
  shardCount = CHROMIUM_SHARD_COUNT,
  mixPlanSpec = MIX_PLAN_SPEC,
}) {
  assert.ok(Number.isInteger(shardCount) && shardCount > 1, "Invalid shard count");
  validateIdentityList(allTests, "Complete Chromium inventory");
  assert.equal(baseShards.length, shardCount, "Expected one base list per shard");

  const complete = new Set(allTests);
  const baseOccurrences = new Map();
  for (const [index, identities] of baseShards.entries()) {
    validateIdentityList(identities, `Base shard ${index + 1}`);
    for (const identity of identities) {
      assert.ok(complete.has(identity), `Base shard contains an unexpected test: ${identity}`);
      baseOccurrences.set(identity, (baseOccurrences.get(identity) ?? 0) + 1);
    }
  }
  assert.equal(baseOccurrences.size, complete.size, "Base shards do not cover the full inventory");
  for (const identity of complete) {
    assert.equal(baseOccurrences.get(identity), 1, `Base shards do not assign exactly one copy of: ${identity}`);
  }

  const mixPlan = allTests.filter(
    (identity) => identity.startsWith(`${mixPlanSpec} :: `),
  );
  assert.ok(mixPlan.length >= 3, "Mix Plan needs enough cases to cover three shards");

  const result = baseShards.map((identities) =>
    identities.filter((identity) => !identity.startsWith(`${mixPlanSpec} :: `)),
  );
  const recipientIndexes = result
    .map((identities, index) => ({ index, load: identities.length }))
    .sort((left, right) => left.load - right.load || left.index - right.index)
    .slice(0, 3)
    .map(({ index }) => index);
  const currentLoads = result.map((identities) => identities.length);
  for (const [index, identity] of mixPlan.entries()) {
    const recipientIndex = index < recipientIndexes.length
      ? recipientIndexes[index]
      : recipientIndexes.reduce((best, candidate) =>
        currentLoads[candidate] < currentLoads[best] ? candidate : best,
      );
    result[recipientIndex].push(identity);
    currentLoads[recipientIndex] += 1;
  }

  const mixPlanShardCount = result.filter(
    (identities) => identities.some((identity) => identity.startsWith(`${mixPlanSpec} :: `)),
  ).length;
  assert.ok(mixPlanShardCount >= 3, "Mix Plan must run in at least three shards");

  const occurrences = new Map();
  for (const identities of result) {
    for (const identity of identities) {
      occurrences.set(identity, (occurrences.get(identity) ?? 0) + 1);
    }
  }
  assert.equal(occurrences.size, complete.size, "Planned shards do not cover the full inventory");
  for (const identity of complete) {
    assert.equal(occurrences.get(identity), 1, `Planned shards do not assign exactly one copy of: ${identity}`);
  }

  return result;
}

function discoverTests({
  calculatorRoot,
  configName,
  extraArgs = [],
  env = process.env,
}) {
  const invocation = playwrightCliInvocation(calculatorRoot, [
    "test", "--list", "--reporter=list", "--config", configName, ...extraArgs,
  ]);
  const result = spawnSync(
    invocation.command,
    invocation.args,
    {
      cwd: calculatorRoot,
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  if (result.error || result.status !== 0) {
    const detail = [result.error?.message, result.stdout, result.stderr]
      .filter(Boolean)
      .join("\n");
    throw new Error(`Chromium test discovery failed:\n${detail}`);
  }

  const identities = [];
  for (const line of result.stdout.split(/\r?\n/u)) {
    const match = line.match(/^\s+\[([^\]]+)\] › (.+\.spec\.ts):\d+:\d+ › (.+)$/u);
    if (match) {
      identities.push(`artifacts/run-calculator/e2e/${match[2]} :: ${match[3]}`);
    }
  }
  validateIdentityList(identities, "Discovered Chromium tests");
  return identities;
}

export function buildChromiumShardLists({
  calculatorRoot = defaultRoot,
  allTests,
  shardDirectory = defaultShardDirectory,
  env = process.env,
} = {}) {
  const shardEnvironment = chromiumShardDiscoveryEnvironment(env);
  const fullTests = allTests ?? discoverTests({
    calculatorRoot,
    configName: "playwright.ci.config.ts",
    env: shardEnvironment,
  });
  const reviewedTests = reviewedChromiumIdentities(calculatorRoot);
  assert.deepEqual(
    [...fullTests].sort(),
    [...reviewedTests].sort(),
    "Discovered Chromium tests differ from the reviewed full-browser contract",
  );

  const baseShards = Array.from({ length: CHROMIUM_SHARD_COUNT }, (_, index) =>
    discoverTests({
      calculatorRoot,
      configName: "playwright.ci.config.ts",
      extraArgs: ["--shard", `${index + 1}/${CHROMIUM_SHARD_COUNT}`],
      env: shardEnvironment,
    }),
  );
  const planned = planChromiumShardTests({ allTests: fullTests, baseShards });
  const directory = resolve(calculatorRoot, shardDirectory);
  mkdirSync(directory, { recursive: true });

  return planned.map((identities, index) => {
    const path = resolve(
      directory,
      `chromium-${index + 1}-of-${CHROMIUM_SHARD_COUNT}.txt`,
    );
    writeFileSync(
      path,
      playwrightTestList(identities.map((identity) => ({ identity }))),
    );
    return { shard: `${index + 1}/${CHROMIUM_SHARD_COUNT}`, identities, args: ["--test-list", path] };
  });
}

export function chromiumShardArguments({
  shard,
  calculatorRoot = defaultRoot,
  env = process.env,
} = {}) {
  assert.match(
    shard ?? "",
    new RegExp(`^[1-${CHROMIUM_SHARD_COUNT}]\\/${CHROMIUM_SHARD_COUNT}$`, "u"),
    "Invalid Chromium shard",
  );
  const selected = buildChromiumShardLists({ calculatorRoot, env })
    .find((item) => item.shard === shard);
  assert.ok(selected, `Missing Chromium shard ${shard}`);
  return selected.args;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  assert.equal(process.argv.length, 3, "Usage: chromium-shard-selection.mjs SHARD");
  const args = chromiumShardArguments({ shard: process.argv[2] });
  console.log(args.join("\n"));
}
