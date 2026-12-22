import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import {
  balanceWebkitCases, reviewedBrowserIdentities, WEBKIT_CALIBRATION_STRATEGY,
} from "../../artifacts/run-calculator/scripts/webkit-shard-calibration.mjs";
import {
  ciShardArguments, validateWebkitShardManifest,
} from "../../artifacts/run-calculator/scripts/webkit-shard-selection.mjs";

function fixture(expected) {
  return {
    schemaVersion: 1, engine: "webkit", playwrightVersion: "1.65.2",
    runner: { image: "ubuntu-24.04", architecture: "x64", nodeMajor: 26, workers: 1 },
    sourceRun: "https://github.com/example/example/actions/runs/123",
    sourceRevision: "a".repeat(40), strategy: WEBKIT_CALIBRATION_STRATEGY,
    // Synthetic unit-test durations, never accepted CI timing evidence.
    shards: balanceWebkitCases(expected.map((identity, index) => ({
      identity, durationMs: index + 1,
    })), expected),
  };
}

test("measured manifests reject invalid provenance and inventories, and rebalance stale ownership", () => {
  const expected = Array.from({ length: 8 }, (_, i) =>
    `artifacts/run-calculator/e2e/fixture-${i}.spec.ts :: suite › case`);
  const manifest = fixture(expected);
  const validated = validateWebkitShardManifest(manifest, expected, "1.65.2");
  assert.notEqual(validated, manifest);
  assert.deepEqual(validated.shards, manifest.shards);
  for (const mutate of [
    (m) => { m.playwrightVersion = "1.65.1"; },
    (m) => { m.runner.image = "ubuntu-22.04"; },
    (m) => { m.sourceRun = ""; },
    (m) => { m.shards[0].cases.pop(); },
    (m) => { m.shards[0].cases.push(m.shards[1].cases[0]); },
  ]) {
    const changed = structuredClone(manifest);
    mutate(changed);
    assert.throws(() => validateWebkitShardManifest(changed, expected, "1.65.2"));
  }

  const staleOwnership = structuredClone(manifest);
  [staleOwnership.shards[0].cases, staleOwnership.shards[1].cases] = [
    staleOwnership.shards[1].cases,
    staleOwnership.shards[0].cases,
  ];
  staleOwnership.shards[0].estimatedTestMs += 1;
  const rebalanced = validateWebkitShardManifest(staleOwnership, expected, "1.65.2");
  assert.deepEqual(rebalanced.shards, manifest.shards);
});

test("measured selection materializes the exact full contract without a second builtin shard", () => {
  const cwd = mkdtempSync(resolve(tmpdir(), "webkit-shard-selection-"));
  try {
    const expected = reviewedBrowserIdentities();
    const manifest = fixture(expected);
    mkdirSync(resolve(cwd, "scripts"), { recursive: true });
    mkdirSync(resolve(cwd, "node_modules/@playwright/test"), { recursive: true });
    writeFileSync(resolve(cwd, "scripts/webkit-shards.json"), JSON.stringify(manifest));
    writeFileSync(resolve(cwd, "node_modules/@playwright/test/package.json"),
      JSON.stringify({ version: "1.65.2" }));
    const actual = [];
    for (let index = 1; index <= 4; index += 1) {
      const args = ciShardArguments({
        engine: "webkit", shard: `${index}/4`, strategy: "measured", calculatorRoot: cwd,
      });
      assert.equal(args[0], "--test-list");
      assert.equal(args.length, 2);
      assert.ok(!args.includes("--shard"));
      const list = readFileSync(args[1], "utf8").trim().split("\n");
      actual.push(...list);
      assert.equal(list.length, manifest.shards[index - 1].cases.length);
    }
    assert.equal(actual.length, expected.length);
    assert.equal(new Set(actual).size, expected.length);
    assert.ok(actual.every((line) => !line.includes(".spec.ts:")));
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});

test("Chromium and explicit builtin calibration remain unchanged; measured mode never silently falls back", () => {
  assert.deepEqual(ciShardArguments({ engine: "chromium", shard: "2/4", strategy: "measured" }),
    ["--shard", "2/4"]);
  assert.deepEqual(ciShardArguments({ engine: "webkit", shard: "2/4", strategy: "builtin" }),
    ["--shard", "2/4"]);
  assert.throws(() => ciShardArguments({
    engine: "webkit", shard: "1/4", strategy: "unknown",
  }), /Unknown WebKit shard strategy/u);
  const cwd = mkdtempSync(resolve(tmpdir(), "webkit-missing-calibration-"));
  try {
    assert.throws(() => ciShardArguments({
      engine: "webkit", shard: "1/4", strategy: "measured", calculatorRoot: cwd,
    }), /manifest missing/u);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
