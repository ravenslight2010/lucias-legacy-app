import assert from "node:assert/strict";
import { test } from "node:test";
import {
  balanceWebkitCases, measuredWebkitCases, playwrightTestList, reviewedBrowserIdentities,
} from "../../artifacts/run-calculator/scripts/webkit-shard-calibration.mjs";
import { validateWebkitShardManifest } from "../../artifacts/run-calculator/scripts/webkit-shard-selection.mjs";

const prefix = "artifacts/run-calculator/e2e/";
const item = (file, title, durationMs) => ({
  identity: `${prefix}${file}.spec.ts :: ${title}`, durationMs,
});
function report(cases) {
  return {
    config: {
      version: "1.65.2", workers: 1, projects: [{ name: "webkit" }],
      metadata: { browserCiCalibration: {
        githubActions: true, imageOS: "ubuntu24", architecture: "x64", nodeMajor: 26,
        sourceRun: "https://github.com/example/example/actions/runs/123",
        sourceRevision: "a".repeat(40),
      } },
    },
    suites: cases.map((value) => {
      const [file, title] = value.identity.slice(prefix.length).split(" :: ");
      return { title: file, suites: [{ title: "group", specs: [{
        file, title, tests: [{
          projectName: "webkit", expectedStatus: "passed", status: "expected",
          results: [{ status: "passed", duration: value.durationMs }],
        }],
      }] }] };
    }),
  };
}

test("calibration preserves nested titles and exact successful duration measurements", () => {
  const cases = [item("first", "case A", 20), item("second", "case B", 30)];
  const expected = cases.map((c) => c.identity.replace(" :: ", " :: group › "));
  const result = measuredWebkitCases([report(cases)], expected);
  assert.equal(result.playwrightVersion, "1.65.2");
  assert.deepEqual(result.cases.map((c) => c.identity), expected);
  assert.deepEqual(result.cases.map((c) => c.durationMs), [20, 30]);
});

test("calibration rejects failed, skipped, retried, missing and duplicate measurements", () => {
  const cases = [item("first", "case A", 20)];
  const expected = cases.map((c) => c.identity.replace(" :: ", " :: group › "));
  for (const mutate of [
    (r) => { r.suites[0].suites[0].specs[0].tests[0].status = "unexpected"; },
    (r) => { r.suites[0].suites[0].specs[0].tests[0].expectedStatus = "skipped"; },
    (r) => { r.suites[0].suites[0].specs[0].tests[0].results.push({ status: "passed", duration: 9 }); },
    (r) => { r.suites = []; },
    (r) => { r.suites.push(r.suites[0]); },
    (r) => { r.errors = [{ message: "runner failed" }]; },
    (r) => { r.config.projects = [{ name: "chromium" }]; },
    (r) => { r.config.workers = 2; },
    (r) => { r.config.metadata.browserCiCalibration.imageOS = "ubuntu22"; },
    (r) => { r.config.metadata.browserCiCalibration.githubActions = false; },
    (r) => { r.suites[0].suites[0].specs[0].tests[0].results[0].duration = NaN; },
  ]) {
    const input = report(cases);
    mutate(input);
    assert.throws(() => measuredWebkitCases([input], expected));
  }
  const input = report(cases);
  const other = report([item("second", "case B", 10)]);
  other.config.version = "1.66.0";
  assert.throws(() => measuredWebkitCases([input, other], [...expected,
    `${prefix}second.spec.ts :: group › case B`,
  ]), /different Playwright versions/u);
  other.config.version = input.config.version;
  other.config.metadata.browserCiCalibration.sourceRevision = "b".repeat(40);
  assert.throws(() => measuredWebkitCases([input, other], [...expected,
    `${prefix}second.spec.ts :: group › case B`,
  ]), /different runs or revisions/u);
});

test("duration balancing is deterministic and preserves serial file ownership", () => {
  const cases = [
    item("serial", "first", 50), item("serial", "second", 50),
    ...Array.from({ length: 8 }, (_, i) => item("mix-plan", `parallel ${i}`, 25)),
    item("other", "case", 100),
  ];
  const expected = cases.map((c) => c.identity);
  const result = balanceWebkitCases(cases, expected);
  assert.deepEqual(balanceWebkitCases([...cases].reverse(), expected), result);
  assert.equal(new Set(result.flatMap((s) => s.cases.map((c) => c.identity))).size, cases.length);
  assert.equal(result.filter((s) => s.cases.some((c) => c.identity.includes("/serial.spec.ts"))).length, 1);
  assert.ok(Math.max(...result.map((s) => s.estimatedTestMs)) <= 100);
  assert.throws(() => balanceWebkitCases(cases.slice(1), expected), /Missing/u);
  assert.throws(() => balanceWebkitCases([...cases, cases[0]], expected), /Duplicate/u);
});

test("measured WebKit inventories rebalance stale stored shard ownership", () => {
  const cases = [
    item("serial", "first", 50),
    item("serial", "second", 50),
    item("mix-plan", "parallel one", 25),
    item("mix-plan", "parallel two", 25),
    item("other", "case", 100),
  ];
  const expected = cases.map((c) => c.identity);
  const manifest = {
    schemaVersion: 1,
    engine: "webkit",
    playwrightVersion: "1.65.2",
    runner: {
      image: "ubuntu-24.04",
      architecture: "x64",
      nodeMajor: 26,
      workers: 1,
    },
    sourceRun: "https://github.com/example/example/actions/runs/123",
    sourceRevision: "a".repeat(40),
    strategy: "longest-processing-time; whole-file except explicitly parallel Mix Plan cases",
    shards: balanceWebkitCases(cases, expected),
  };
  manifest.shards[0].cases.push(...manifest.shards[1].cases.splice(0, 1));

  const result = validateWebkitShardManifest(manifest, expected, "1.65.2");

  assert.deepEqual(
    result.shards,
    balanceWebkitCases(cases, expected),
    "Stored ownership must be recalculated from the validated duration inventory",
  );
  assert.equal(new Set(result.shards.flatMap((shard) =>
    shard.cases.map((value) => value.identity),
  )).size, expected.length);
});

test("test lists preserve complete describe paths without location-number drift", () => {
  assert.equal(playwrightTestList([item("mix-plan", "group › case", 10)]),
    "mix-plan.spec.ts › group › case\n");
  assert.throws(() => playwrightTestList([{ identity: `${prefix}file.spec.ts :: bad\ncase` }]));
  const identities = reviewedBrowserIdentities();
  assert.equal(identities.length, 241);
  assert.equal(new Set(identities).size, 241);
});
