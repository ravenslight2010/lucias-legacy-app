import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

const prefix = "artifacts/run-calculator/e2e/";
const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export const WEBKIT_CALIBRATION_STRATEGY =
  "longest-processing-time; whole-file except explicitly parallel Mix Plan cases";

export function reviewedBrowserIdentities(source = readFileSync(new URL(
  "../../../scripts/src/full-browser-case-contract.mts", import.meta.url,
), "utf8")) {
  return ["FULL_BROWSER_EXPECTED_CASE_IDENTITIES", "FULL_BROWSER_CI_ONLY_CASE_IDENTITIES"]
    .flatMap((name) => {
      const block = source.match(new RegExp(
        `export const ${name}:\\s*readonly string\\[\\]\\s*=\\s*\\[([\\s\\S]*?)\\n\\];`, "u",
      ));
      assert.ok(block, `Missing reviewed identity array: ${name}`);
      return [...block[1].matchAll(/^\s*("(?:[^"\\]|\\.)*"),?$/gmu)]
        .map((match) => JSON.parse(match[1]));
    });
}

function validateCases(cases, expected) {
  assert.ok(expected.length > 0, "The reviewed inventory is empty");
  assert.equal(new Set(expected).size, expected.length, "Duplicate reviewed identities");
  const seen = new Set();
  for (const item of [...cases].sort((a, b) => compareText(a.identity, b.identity))) {
    assert.ok(expected.includes(item.identity), `Unexpected measured identity: ${item.identity}`);
    assert.ok(!seen.has(item.identity), `Duplicate measured identity: ${item.identity}`);
    seen.add(item.identity);
    assert.ok(Number.isFinite(item.durationMs) && item.durationMs >= 0,
      `Invalid duration: ${item.identity}`);
  }
  const missing = expected.filter((identity) => !seen.has(identity));
  assert.equal(missing.length, 0, `Missing measured identities:\n${missing.join("\n")}`);
  assert.ok(cases.some((item) => item.durationMs > 0), "Measurements contain no elapsed time");
}

export function measuredWebkitCases(reports, expected) {
  assert.ok(reports.length > 0, "No WebKit result reports supplied");
  const versions = new Set();
  const provenance = new Set();
  const cases = [];
  for (const report of reports) {
    assert.equal((report.errors ?? []).length, 0, "Runner errors invalidate calibration");
    assert.deepEqual(report.config?.projects?.map((project) => project.name), ["webkit"],
      "Calibration requires the full-inventory WebKit project, not another engine or focused lane");
    assert.equal(report.config?.workers, 1, "Calibration requires the CI single-worker policy");
    const source = report.config?.metadata?.browserCiCalibration;
    assert.equal(source?.githubActions, true, "Calibration requires GitHub Actions provenance");
    assert.equal(source.imageOS, "ubuntu24", "Calibration requires the pinned Ubuntu 24 image");
    assert.equal(source.architecture, "x64", "Calibration requires x64 measurements");
    assert.equal(source.nodeMajor, 24, "Calibration requires Node 24 measurements");
    assert.match(source.sourceRun,
      /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+$/u, "Invalid source run");
    assert.match(source.sourceRevision, /^[a-f0-9]{40}$/u, "Invalid source revision");
    provenance.add(JSON.stringify({
      sourceRun: source.sourceRun, sourceRevision: source.sourceRevision,
    }));
    assert.match(report.config?.version ?? "", /^\d+\.\d+\.\d+$/u, "Missing Playwright version");
    versions.add(report.config.version);
    function visit(suite, parents, depth) {
      const titles = depth === 0 ? [] : [...parents, suite.title];
      for (const spec of suite.specs ?? []) {
        for (const test of spec.tests ?? []) {
          const identity = `${prefix}${spec.file} :: ${[...titles, spec.title].join(" › ")}`;
          assert.equal(test.projectName, "webkit", `Wrong engine: ${identity}`);
          assert.equal(test.status, "expected", `Non-passing case: ${identity}`);
          assert.equal(test.expectedStatus, "passed", `Non-passing expectation: ${identity}`);
          assert.equal(test.results?.length, 1, `Retried or unattempted case: ${identity}`);
          assert.equal(test.results[0].status, "passed", `Non-passing attempt: ${identity}`);
          cases.push({ identity, durationMs: test.results[0].duration });
        }
      }
      for (const child of suite.suites ?? []) visit(child, titles, depth + 1);
    }
    for (const suite of report.suites ?? []) visit(suite, [], 0);
  }
  assert.equal(versions.size, 1, "Cannot combine different Playwright versions");
  assert.equal(provenance.size, 1, "Cannot combine different runs or revisions");
  validateCases(cases, expected);
  return {
    playwrightVersion: [...versions][0],
    ...JSON.parse([...provenance][0]),
    cases: cases.sort((a, b) => compareText(a.identity, b.identity)),
  };
}

export function balanceWebkitCases(cases, expected, shardCount = 4) {
  validateCases(cases, expected);
  assert.ok(Number.isInteger(shardCount) && shardCount > 0, "Invalid shard count");
  const groups = new Map();
  for (const item of [...cases].sort((a, b) => compareText(a.identity, b.identity))) {
    const file = item.identity.split(" :: ")[0];
    // Existing Chromium sharding already splits this explicitly parallel,
    // independently seeded suite. Keep all other files together, preserving
    // serial tests, beforeAll fixtures and their order.
    const key = file === `${prefix}mix-plan.spec.ts` ? item.identity : file;
    const group = groups.get(key) ?? { key, durationMs: 0, cases: [] };
    group.durationMs += item.durationMs;
    group.cases.push({ ...item });
    groups.set(key, group);
  }
  const shards = Array.from({ length: shardCount }, (_, index) => ({
    shard: `${index + 1}/${shardCount}`, estimatedTestMs: 0, cases: [],
  }));
  const ordered = [...groups.values()].sort((a, b) =>
    b.durationMs - a.durationMs || compareText(a.key, b.key));
  for (const group of ordered) {
    const target = [...shards].sort((a, b) =>
      a.estimatedTestMs - b.estimatedTestMs || compareText(a.shard, b.shard))[0];
    target.estimatedTestMs += group.durationMs;
    target.cases.push(...group.cases);
  }
  for (const shard of shards) {
    shard.cases.sort((a, b) => compareText(a.identity, b.identity));
    assert.ok(shard.cases.length > 0, `Empty measured shard: ${shard.shard}`);
  }
  return shards;
}

export function playwrightTestList(cases) {
  return cases.map(({ identity }) => {
    assert.ok(identity.startsWith(prefix), "Unexpected test-list root");
    assert.ok(!/[\r\n]/u.test(identity), "Multiline test-list identity");
    return identity.slice(prefix.length).replace(" :: ", " › ");
  }).join("\n") + "\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      "source-run": { type: "string" },
      "source-revision": { type: "string" },
      output: { type: "string" },
    },
  });
  assert.match(values["source-run"] ?? "",
    /^https:\/\/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+$/u, "Missing source run URL");
  assert.match(values["source-revision"] ?? "", /^[a-f0-9]{40}$/u, "Missing source revision");
  assert.ok(values.output, "An explicit output path is required");
  const expected = reviewedBrowserIdentities();
  const measurements = measuredWebkitCases(
    positionals.map((file) => JSON.parse(readFileSync(file, "utf8"))), expected,
  );
  assert.equal(values["source-run"], measurements.sourceRun, "Source run does not match the reports");
  assert.equal(values["source-revision"], measurements.sourceRevision, "Source revision does not match the reports");
  const manifest = {
    schemaVersion: 1,
    engine: "webkit",
    playwrightVersion: measurements.playwrightVersion,
    runner: { image: "ubuntu-24.04", architecture: "x64", nodeMajor: 24, workers: 1 },
    sourceRun: values["source-run"],
    sourceRevision: values["source-revision"],
    strategy: WEBKIT_CALIBRATION_STRATEGY,
    shards: balanceWebkitCases(measurements.cases, expected),
  };
  writeFileSync(values.output, JSON.stringify(manifest, null, 2) + "\n", { flag: "wx" });
  console.log(`Wrote ${expected.length} successful WebKit measurements across ${manifest.shards.length} shards.`);
}
