import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { reducedMotionHarness } from "../../artifacts/run-calculator/e2e/reduced-motion-harness.mjs";
import { BROWSER_CI_LANES, browserCiMatrix } from "./browser-ci-matrix.mjs";

const workflowDirectory = new URL("../../.github/workflows/", import.meta.url);
const read = (name) => readFileSync(new URL(name, workflowDirectory), "utf8");

test("workflow actions are pinned and pull requests cannot use trusted-target execution", () => {
  for (const name of readdirSync(workflowDirectory).filter((name) => name.endsWith(".yml"))) {
    const source = read(name);
    assert.doesNotMatch(source, /pull_request_target/);
    assert.match(source, /permissions:\s*\n\s+contents: read/);
    for (const match of source.matchAll(/uses:\s+([^\s#]+)/g)) {
      assert.match(match[1], /@[a-f0-9]{40}$/, `${name}: unpinned action`);
    }
    assert.doesNotMatch(source, /continue-on-error:\s*true/);
  }
});

test("browser shards retain isolated data and safe failure evidence", () => {
  const source = read("playwright.yml");
  assert.match(source, /fromJSON\(needs\.browser-matrix\.outputs\.matrix\)/);
  for (let n = 1; n <= 4; n++) {
    assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === `chromium-${n}`), {
      lane: `chromium-${n}`, config: "ci", shard: `${n}/4`, browsers: "chromium", browser_cache: "chromium",
    });
    assert.deepEqual(BROWSER_CI_LANES.find((lane) => lane.lane === `webkit-full-${n}`), {
      lane: `webkit-full-${n}`, config: "webkit-ci", shard: `${n}/4`, browsers: "webkit",
      browser_cache: "webkit", shard_weights: "19:3:14:14", shard_strategy: "measured",
    });
  }
  assert.match(source, /fail-fast: false/);
  assert.match(source, /POSTGRES_DB: run_calc_e2e/);
  assert.match(source, /E2E_APPROVED_DESTRUCTIVE_MODE: "1"/);
  assert.match(source, /if: always\(\)/);
  assert.match(source, /trace_policy=off/);
  assert.doesNotMatch(source, /--trace=retain-on-failure/);
  assert.match(source, /--trace=\$trace_policy/);
  const mobileWorkflow = read("mobile-platforms.yml");
  assert.match(mobileWorkflow, /--trace=off/);
  assert.doesNotMatch(mobileWorkflow, /--trace=retain-on-failure/);
  assert.match(source, /artifacts\/run-calculator\/test-results\//);
  assert.match(source, /artifacts\/run-calculator\/playwright-report\//);
  assert.match(source, /name: playwright-\$\{\{ matrix\.lane \}\}-evidence/);
  assert.match(source, /Restore versioned Playwright browser cache/);
  assert.match(source, /hashFiles\('pnpm-lock\.yaml'\)/);
  assert.match(source, /Install lane browser engines and verify cached revisions/);
  assert.match(source, /matrix\.browsers/);
  assert.match(source, /Verify complete Chromium shard inventory/);
  assert.match(source, /Verify complete Playwright WebKit shard inventory/);
  assert.match(source, /PWTEST_SHARD_WEIGHTS: \$\{\{ matrix\.shard_weights \|\| '19:3:14:14' \}\}/);
  assert.match(source, /matrix\.lane == 'chromium-1'/);
  assert.equal(BROWSER_CI_LANES.length, 29);
  assert.equal(new Set(BROWSER_CI_LANES.map((lane) => lane.lane)).size, 29);
  for (const lane of BROWSER_CI_LANES) {
    assert.ok(lane.browsers, `${lane.lane}: required engines must be explicit`);
    assert.ok(lane.browser_cache, `${lane.lane}: cache grouping must be explicit`);
  }
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /workers: 1/);
  assert.match(config, /Keep the CI runner concurrency unchanged/);
  const baseConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.config.ts", import.meta.url,
  ), "utf8");
  assert.match(baseConfig, /screenshot: "only-on-failure"/);
  assert.match(baseConfig, /trace: "retain-on-failure"/);
  for (const name of [
    "playwright.android-chrome-device.config.ts",
    "playwright.ios-safari-pwa.config.ts",
  ]) {
    const deviceConfig = readFileSync(new URL(
      `../../artifacts/run-calculator/${name}`, import.meta.url,
    ), "utf8");
    assert.match(deviceConfig, /trace: process\.env\.CI \? "off" : "retain-on-failure"/);
  }
  const mixPlan = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/mix-plan.spec.ts", import.meta.url,
  ), "utf8");
  assert.match(mixPlan, /test\.describe\.parallel\("Mix Plan/);
  assert.match(mixPlan, /test\.beforeEach\(async \(\) => \{[\s\S]*?DELETE FROM daily_sync/);
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  assert.equal(packageJson.scripts["check:e2e:ci-shards"], "node scripts/check-ci-shards.mjs");
  assert.equal(
    packageJson.scripts["check:e2e:ci-webkit-shards"],
    "CI_BROWSER_ENGINE=webkit node scripts/check-ci-shards.mjs",
  );
  const inventoryScript = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/check-ci-shards.mjs", import.meta.url,
  ), "utf8");
  assert.match(inventoryScript, /--list/);
  assert.match(inventoryScript, /ciShardArguments/);
  assert.match(source, /selection="\$\(node scripts\/webkit-shard-selection\.mjs/);
  assert.match(source, /CI_WEBKIT_SHARD_STRATEGY: \$\{\{ matrix\.shard_strategy \|\| 'builtin' \}\}/);
  assert.match(inventoryScript, /playwright\.config\.ts/);
  assert.match(inventoryScript, /playwright\.webkit-ci\.config\.ts/);
  assert.match(inventoryScript, /exactly once/);
  assert.match(inventoryScript, /FULL_BROWSER_CI_ONLY_CASE_IDENTITIES/);
  const webkitConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.webkit-ci.config.ts", import.meta.url,
  ), "utf8");
  const chromiumCiConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.match(webkitConfig, /playwright\.ci\.config/);
  assert.match(webkitConfig, /webkitLaunchOptions/);
  assert.match(webkitConfig, /Desktop Safari/);
  assert.match(chromiumCiConfig, /ci-results\.json/);
  assert.match(webkitConfig, /ci-webkit-results\.json/);
  assert.match(source, /id: browser-cache/);
  assert.match(source, /PLAYWRIGHT_CACHE_MATCHED_KEY/);
  assert.match(source, /Summarize browser coverage, reliability, and timing/);
  assert.match(source, /actions\/cache\/restore@[a-f0-9]{40}/);
  assert.match(source, /actions\/cache\/save@[a-f0-9]{40}/);
  assert.match(source, /runs-on: ubuntu-24\.04/);
  assert.match(source, /cold_browser_cache/);
  assert.match(source, /hashFiles\('pnpm-lock\.yaml'\)/);
  const browserCacheBlock = source.slice(
    source.indexOf("Restore versioned Playwright browser cache"),
    source.indexOf("Install lane browser engines and verify cached revisions"),
  );
  assert.match(browserCacheBlock, /matrix\.browser_cache \}\}-v1/);
  assert.match(browserCacheBlock, /restore-keys:[\s\S]*matrix\.browser_cache \}\}-/);
  assert.match(browserCacheBlock, /same lockfile, runner, and browser group/);
  const resultReporter = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/report-ci-browser-results.mjs", import.meta.url,
  ), "utf8");
  assert.match(resultReporter, /Shard wall time/);
  assert.match(resultReporter, /Sum of test-attempt time/);
  assert.match(resultReporter, /Browser setup cache/);
  assert.match(resultReporter, /"--reporter=list"/);
});

test("bounded manual calibration retains every full-engine shard and routine CI retains all lanes", () => {
  assert.deepEqual(browserCiMatrix().include, BROWSER_CI_LANES);
  assert.deepEqual(browserCiMatrix("all").include, BROWSER_CI_LANES);
  assert.deepEqual(browserCiMatrix("full-browsers").include,
    BROWSER_CI_LANES.filter((lane) => ["ci", "webkit-ci"].includes(lane.config)));
  assert.equal(browserCiMatrix("full-browsers").include.length, 8);
  assert.deepEqual(
    browserCiMatrix("full-browsers").include.slice(0, 4).map((lane) => lane.lane),
    ["chromium-1", "webkit-full-1", "chromium-2", "webkit-full-2"],
    "the first runner wave should include both engines to limit added wall time",
  );
  assert.deepEqual(browserCiMatrix("webkit").include,
    BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci"));
  assert.equal(browserCiMatrix("webkit").include.length, 4);
  assert.deepEqual(browserCiMatrix("pwa-diagnostic").include, [{
    ...BROWSER_CI_LANES.find((lane) => lane.config === "pwa"),
    lane: "pwa-worker-lifecycle-diagnostic",
    grep: "confirmed manual two-build handoff",
    projects: ["chromium", "phone-chromium", "tablet-portrait-chromium"],
    worker_diagnostics: true,
  }]);
  assert.match(read("playwright.yml"), /PWA_WORKER_DIAGNOSTICS: \$\{\{ inputs\.suite == 'pwa-diagnostic'/);
  assert.doesNotMatch(read("playwright.yml"), /PWA_WORKER_DIAGNOSTICS:.*baseline-repairs/);
  assert.match(read("playwright.yml"), /args\+=\(--grep "\$LANE_TEST_GREP"\)/);
  assert.deepEqual(browserCiMatrix("manager-diagnostic").include.map((lane) => lane.config),
    ["ci", "webkit-ci"]);
  assert.ok(browserCiMatrix("manager-diagnostic").include.every((lane) =>
    lane.diagnostic_spec === "e2e/manager-action-queue-stale.spec.ts"));
  const failureDiagnostics = browserCiMatrix("full-browser-diagnostics").include;
  assert.deepEqual(failureDiagnostics.map((lane) => lane.lane), [
    "webkit-full-inventory-failure-diagnostics",
    "chromium-baseline-failure-diagnostics",
  ]);
  assert.ok(failureDiagnostics.every((lane) => lane.diagnostic_specs.length > 0));
  assert.ok(failureDiagnostics[0].diagnostic_specs.includes("e2e/screen-off-wake.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/recipe-refresh-start-freeze.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/home-deferred-panels.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/sync-convergence.spec.ts"));
  assert.ok(failureDiagnostics[1].diagnostic_specs.includes("e2e/visual-regression.spec.ts"));
  assert.match(failureDiagnostics[0].grep, /cheese recipe edits refresh pending runs/);
  assert.match(failureDiagnostics[0].grep, /sauce recipe refresh stays with its original run/);
  assert.match(failureDiagnostics[0].grep, /wake enforces reset epoch and client-date scope/);
  assert.match(failureDiagnostics[1].grep, /Home opens each deferred panel/);
  assert.match(failureDiagnostics[1].grep, /desktop production states: live run/);
  assert.match(read("playwright.yml"), /DIAGNOSTIC_SPECS: \$\{\{ join\(matrix\.diagnostic_specs, ' '\) \}\}/);
  assert.match(read("playwright.yml"), /read -r -a diagnostic_specs <<< "\$DIAGNOSTIC_SPECS"/);
  assert.match(read("playwright.yml"), /!matrix\.diagnostic_specs && \(matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci'\)/);
  assert.deepEqual(browserCiMatrix("webkit-dialog-speed-diagnostic").include, [
    {
      lane: "webkit-dialog-speed-regression-diagnostic",
      config: "webkit-ci",
      browsers: "webkit",
      browser_cache: "webkit",
      diagnostic_specs: [
        "e2e/department-workflow-navigation.spec.ts",
        "e2e/phone-layout.spec.ts",
        "e2e/screen-off-wake.spec.ts",
      ],
      grep: "production, warehouse, QC, and management remain connected"
        + "|Floor Mode remains opaque and closable at 375x812"
        + "|focused sign-in fields stay reachable when the virtual keyboard reduces the viewport"
        + "|speed adjustment during a dough run stays aligned across screen wake",
    },
    {
      lane: "chromium-speed-cadence-diagnostic",
      config: "ci",
      browsers: "chromium",
      browser_cache: "chromium",
      diagnostic_specs: ["e2e/phone-layout.spec.ts", "e2e/screen-off-wake.spec.ts"],
      grep: "focused sign-in fields stay reachable when the virtual keyboard reduces the viewport"
        + "|speed adjustment during a dough run stays aligned across screen wake",
    },
  ]);
  assert.deepEqual(browserCiMatrix("sync-diagnostic").include, [{
    ...BROWSER_CI_LANES.find((lane) => lane.config === "sync-convergence"),
    lane: "sync-recovery-phone-write-diagnostic",
    diagnostic_spec: "e2e/sync-convergence.spec.ts",
    grep: "measures canonical edit and foreground recovery latency",
    projects: ["phone-chromium", "tablet-landscape-chromium"],
  }]);
  const calibration = browserCiMatrix("webkit-calibration").include;
  const routineWebkit = BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci");
  assert.equal(calibration.length, 4);
  assert.ok(calibration.every((lane) =>
    lane.config === "webkit-ci" && lane.shard_strategy === "builtin"));
  assert.ok(routineWebkit.every((lane) => lane.shard_strategy === "measured"));
  assert.deepEqual(
    calibration.map(({ shard_strategy: _strategy, ...lane }) => lane),
    routineWebkit.map(({ shard_strategy: _strategy, ...lane }) => lane),
  );
  const captures = browserCiMatrix("visual-baselines").include;
  assert.equal(captures.length, 2);
  assert.deepEqual(captures.map((lane) => lane.config), ["ci", "webkit-ci"]);
  assert.ok(captures.every((lane) => lane.baseline_capture && !lane.shard));
  assert.ok(browserCiMatrix().include.every((lane) => !lane.baseline_capture));
  const repairs = browserCiMatrix("baseline-repairs").include;
  assert.equal(repairs.length, 10);
  assert.equal(repairs.filter((lane) => !lane.diagnostic_spec).length, 8);
  assert.ok(repairs.filter((lane) => !lane.diagnostic_spec)
    .every((lane) => BROWSER_CI_LANES.includes(lane) && !lane.shard));
  assert.deepEqual(repairs.filter((lane) => lane.diagnostic_spec).map((lane) => lane.config),
    ["ci", "webkit-ci"]);
  assert.throws(() => browserCiMatrix("chromium-1"), /Unknown browser CI scope/);
  assert.match(read("playwright.yml"), /BROWSER_SUITE: \$\{\{ inputs\.suite \|\| 'all' \}\}/);
  assert.match(read("playwright.yml"), /!matrix\.baseline_capture/);
  assert.match(read("playwright.yml"), /args\+=\(e2e\/visual-regression\.spec\.ts --update-snapshots\)/);
});

test("CSP checks trust a disposable CA without disabling certificate verification", () => {
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.csp-production.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(config, /ignoreHTTPSErrors: true|NODE_TLS_REJECT_UNAUTHORIZED/);
  assert.match(config, /NODE_EXTRA_CA_CERTS = trustedBundlePath/);
  assert.match(config, /process\.env\.GITHUB_ACTIONS !== "true"/);
  assert.match(config, /process\.platform !== "linux"/);
  assert.match(config, /removeDisposableSystemCa\(\)/);
  assert.match(read("playwright.yml"), /CSP_TRUST_DISPOSABLE_CA: \$\{\{ matrix\.config == 'csp-production'/);
});

test("workspace lanes keep the lockfile-keyed pnpm cache fallback", () => {
  const source = read("ci.yml");
  for (const lane of [
    source.slice(source.indexOf("  linux:"), source.indexOf("  windows:")),
    source.slice(source.indexOf("  windows:")),
  ]) {
    assert.match(lane, /cache: pnpm/);
    assert.match(lane, /cache-dependency-path: pnpm-lock\.yaml/);
  }
});

test("CI auth fixtures have a synthetic signing key in both workspace lanes", () => {
  const source = read("ci.yml");
  for (const lane of [source.slice(source.indexOf("  linux:"), source.indexOf("  windows:")),
    source.slice(source.indexOf("  windows:"))]) {
    assert.match(lane, /SESSION_SECRET: ci-only-disposable-session-key-not-for-production/);
    assert.match(lane, /DATABASE_URL: postgresql:\/\/postgres:postgres@127\.0\.0\.1:5432\/run_calc_/);
  }
});

test("Windows build dependencies are not excluded from the lock graph", () => {
  const source = readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8");
  assert.doesNotMatch(source, /"(?:lightningcss>lightningcss|@tailwindcss\/oxide>@tailwindcss\/oxide)-win32-x64-msvc":\s*["']-["']/);
});

test("the release Home-opening lane runs the guarded phone-only measurement", () => {
  const workflow = read("playwright.yml");
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.home-opening-measurement.config.ts",
    import.meta.url,
  ), "utf8");
  const command = packageJson.scripts["test:e2e:home-opening-measurement"];

  assert.equal(BROWSER_CI_LANES.find((lane) => lane.lane === "home-opening")?.config, "home-opening-measurement");
  assert.match(workflow, /POSTGRES_DB: run_calc_e2e/);
  assert.match(workflow, /playwright\.home-opening-measurement\.config\.ts/);
  assert.match(workflow, /--trace=off/);
  assert.match(command, /--project=phone-chromium/);
  assert.match(command, /measures five cold authenticated Home openings and deferred-panel first use/);
  assert.match(command, /--reporter=list,html --trace=retain-on-failure/);
  assert.match(config, /Home opening measurement requires the isolated runner's disposable local database/);
  assert.match(config, /testMatch: \["home-opening-measurement\.spec\.ts", "home-deferred-panels\.spec\.ts"\]/);
});

test("physical-device credentials are gated behind manual execution", () => {
  const source = read("mobile-platforms.yml");
  const physical = source.slice(source.indexOf("  physical-devices:"));
  assert.match(physical, /if: github\.event_name == 'workflow_dispatch'/);
  assert.match(physical, /secrets\.PLAYWRIGHT_REAL_MOBILE_WS_ENDPOINT/);
  assert.match(physical, /secrets\.PLAYWRIGHT_REAL_IOS_SAFARI_WS_ENDPOINT/);
  assert.match(physical, /NOT RUN/);
});

test("CI reporting does not invoke the incomplete legacy evidence infrastructure", () => {
  const source = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.doesNotMatch(source, /release-duration-reporter/);
  assert.match(source, /reporter:/);
  assert.match(read("security.yml"), /check-tracked-secrets\.mjs/);
});

test("the archive reduced-motion lane keeps calculator coverage without optional preview dependencies", () => {
  const harness = reducedMotionHarness({ exists: () => false });
  assert.equal(harness.hasSandbox, false);
  assert.equal(harness.webServer.length, 1);
  assert.deepEqual(harness.surfaces.map((surface) => surface.name), ["calculator"]);
  assert.ok(harness.webServer[0].cwd.endsWith("run-calculator"));
  assert.equal(harness.surfaces[0].url, harness.webServer[0].url);
});

test("a restored preview artifact enables both its server and its test surfaces", () => {
  const harness = reducedMotionHarness({ exists: () => true, serveBuiltOutput: true });
  assert.equal(harness.webServer.length, 2);
  assert.equal(harness.surfaces.length, 3);
  const previewServer = harness.webServer.find((server) => server.cwd.endsWith("mockup-sandbox"));
  assert.ok(previewServer);
  assert.match(previewServer.command, /vite preview/);
  for (const surface of harness.surfaces.filter((surface) => surface.preview)) {
    assert.ok(surface.url.startsWith(`${previewServer.url}/preview/`));
  }
});
