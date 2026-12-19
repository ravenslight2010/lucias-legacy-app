import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  balanceWebkitCases, playwrightTestList, reviewedBrowserIdentities,
  WEBKIT_CALIBRATION_STRATEGY,
} from "./webkit-shard-calibration.mjs";

const defaultRoot = fileURLToPath(new URL("..", import.meta.url));

export function validateWebkitShardManifest(manifest, expected, playwrightVersion) {
  assert.equal(manifest.schemaVersion, 1, "Unsupported WebKit calibration schema");
  assert.equal(manifest.engine, "webkit", "Wrong calibrated browser engine");
  assert.equal(manifest.playwrightVersion, playwrightVersion,
    "Playwright changed: collect a fresh explicit WebKit calibration");
  assert.deepEqual(manifest.runner, {
    image: "ubuntu-24.04", architecture: "x64", nodeMajor: 26, workers: 1,
  }, "Incompatible calibration platform");
  assert.match(manifest.sourceRun ?? "",
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+$/u, "Invalid calibration source run");
  assert.match(manifest.sourceRevision ?? "", /^[a-f0-9]{40}$/u, "Invalid calibration revision");
  assert.equal(manifest.strategy, WEBKIT_CALIBRATION_STRATEGY,
    "Unsupported WebKit balancing strategy");
  assert.equal(manifest.shards?.length, 4, "Expected four calibrated WebKit shards");
  const measuredCases = manifest.shards.flatMap((shard) => shard.cases);
  // The duration inventory is the evidence; ownership is a derived assignment.
  // Recompute it so suite changes cannot leave a complete calibration stranded
  // in an obsolete shard layout. This still validates exact identity coverage,
  // deterministic balancing, and serial-file affinity.
  return {
    ...manifest,
    shards: balanceWebkitCases(measuredCases, expected, 4),
  };
}

export function ciShardArguments({
  engine, shard, strategy = process.env.CI_WEBKIT_SHARD_STRATEGY ?? "builtin",
  calculatorRoot = defaultRoot,
}) {
  // Chromium's original selection remains independent of WebKit calibration.
  if (engine !== "webkit") return ["--shard", shard];
  assert.ok(["builtin", "measured"].includes(strategy), "Unknown WebKit shard strategy");
  assert.match(shard, /^[1-4]\/4$/u, "Invalid WebKit shard");
  if (strategy === "builtin") return ["--shard", shard];

  const manifestPath = resolve(calculatorRoot, "scripts/webkit-shards.json");
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("Measured WebKit manifest missing; run the explicit calibration lane first.");
    }
    throw error;
  }
  const { version } = JSON.parse(readFileSync(resolve(
    calculatorRoot, "node_modules/@playwright/test/package.json",
  ), "utf8"));
  validateWebkitShardManifest(manifest, reviewedBrowserIdentities(), version);
  const selected = manifest.shards.find((item) => item.shard === shard);
  assert.ok(selected, "Missing calibrated WebKit shard");
  // Sibling of Playwright's output directory: startup must not delete its own
  // selection. Each isolated CI job owns these lists and all mutable evidence.
  const directory = resolve(calculatorRoot, "test-results/webkit-shard-lists");
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, `webkit-${shard.replace("/", "-of-")}.txt`);
  writeFileSync(path, playwrightTestList(selected.cases));
  return ["--test-list", path];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const shard = process.argv[2];
  assert.equal(process.argv.length, 3, "Usage: webkit-shard-selection.mjs SHARD");
  console.log(ciShardArguments({ engine: "webkit", shard }).join("\n"));
}
