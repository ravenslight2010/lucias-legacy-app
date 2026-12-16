import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { BROWSER_CI_LANES, browserCiMatrix } from "./browser-ci-matrix.mjs";
import { reducedMotionHarness } from "../../artifacts/run-calculator/e2e/reduced-motion-harness.mjs";
import { REQUIRED_GATES } from "./automated-readiness.mjs";

const workflowDirectory = new URL("../../.github/workflows/", import.meta.url);
const read = (name) => readFileSync(new URL(name, workflowDirectory), "utf8");

test("workflow actions are pinned and pull requests cannot use trusted-target execution", () => {
  for (const name of readdirSync(workflowDirectory).filter((name) => name.endsWith(".yml"))) {
    const source = read(name);
    assert.doesNotMatch(source, /pull_request_target/);
    assert.match(source, /permissions:\s*\n\s+contents: read/);
    for (const match of source.matchAll(/uses:\s+([^\s#]+)/g)) {
      if (/^\.\/\.github\/workflows\/[a-z-]+\.yml$/.test(match[1])) {
        assert.equal(name, "readiness.yml", "Only the readiness orchestrator may call local workflows");
        assert.ok(readdirSync(workflowDirectory).includes(match[1].split("/").at(-1)));
        continue;
      }
      assert.match(match[1], /@[a-f0-9]{40}$/, `${name}: unpinned action`);
    }
    assert.doesNotMatch(source, /continue-on-error:\s*true/);
  }
});

test("the app runtime and shared Node types stay aligned at Node 26", () => {
  const packageJson = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
  const workspace = readFileSync(new URL("../../pnpm-workspace.yaml", import.meta.url), "utf8");
  const repl = readFileSync(new URL("../../.replit", import.meta.url), "utf8");
  const nvmrc = readFileSync(new URL("../../.nvmrc", import.meta.url), "utf8").trim();

  assert.match(packageJson.engines.node, /^>=26$/);
  assert.match(workspace, /^  '@types\/node': \^26\./m);
  assert.match(repl, /nodejs-26/);
  assert.match(nvmrc, /^26\./);

  for (const name of ["ci.yml", "playwright.yml", "security.yml", "mobile-platforms.yml", "production-backup.yml"]) {
    const source = read(name);
    assert.match(source, /node-version: 26/, `${name}: Node.js setup must use 26`);
    assert.doesNotMatch(source, /node-version: 24/, `${name}: stale Node.js 24 setup`);
  }
  assert.match(read("playwright.yml"), /ubuntu24\.04-node26-/);
});

test("one automatic orchestrator runs all gates on pull requests and main", () => {
  const source = read("readiness.yml");
  assert.match(source, /pull_request:/);
  assert.match(source, /push:\s*\n\s+branches: \[main\]/);
  assert.match(source, /schedule:/);
  assert.match(source, /needs: \[workspace, security, browser, mobile, api-load\]/);
  assert.match(source, /uses: \.\/\.github\/workflows\/api-load-workload\.yml/);
  assert.match(read("api-load-workload.yml"), /workflow_call:/);
  const needs = /needs: \[([^\]]+)\]/.exec(source)?.[1].split(",").map(name => name.trim());
  assert.deepEqual(needs?.sort(), [...REQUIRED_GATES].sort(),
    "The summary evaluator must require every workflow dependency");
  assert.match(source, /if: always\(\)/);
  assert.match(source, /READINESS_RESULTS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(source, /run: node scripts\/src\/automated-readiness\.mjs/);
  for (const name of ["ci.yml", "security.yml", "playwright.yml", "mobile-platforms.yml", "api-load-workload.yml"]) {
    assert.ok(source.includes(`uses: ./.github/workflows/${name}`));
    assert.match(read(name), /workflow_call:/);
    assert.doesNotMatch(read(name), /^  (?:pull_request|push|schedule):/m, "Do not duplicate expensive automatic runs");
  }
});

test("Firefox runs the isolated authenticated lifecycle and reconnect scenarios", () => {
  const source = read("playwright.yml");
  assert.ok(BROWSER_CI_LANES.some((lane) =>
    lane.lane === "firefox"
    && lane.config === "firefox"
    && lane.browsers === "firefox"
    && lane.browser_cache === "firefox",
  ));
  assert.match(source, /playwright install --with-deps \$\{\{ matrix\.browsers \}\}/);
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.firefox.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /testMatch: "release-webkit-smoke.spec.ts"/);
  assert.match(config, /releaseBrowserWebServers\(\)/);
  assert.match(config, /Desktop Firefox/);
  assert.match(config, /width: 390/);
  assert.match(config, /retries: 0/);
});

test("earlier responsive, focus, peer-recovery and runtime-error ports run automatically", () => {
  assert.ok(BROWSER_CI_LANES.some((lane) =>
    lane.lane === "legacy-transfer" && lane.config === "legacy-transfer",
  ));
  assert.match(read("playwright.yml"), /legacy-ci-guards\.mjs -- pnpm exec playwright test/);
  assert.match(read("security.yml"), /node scripts\/src\/legacy-ci-guards\.mjs/);
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.legacy-transfer.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /testMatch: "release-webkit-smoke.spec.ts"/);
  assert.match(config, /grep: \/earlier transfer:\//);
  const source = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/release-webkit-smoke.spec.ts", import.meta.url,
  ), "utf8");
  assert.match(source, /page\.on\("pageerror"/);
  assert.match(source, /"Uncaught browser exceptions"/);
  for (const title of [
    "station workspaces fit six widths and expose named controls",
    "settings keyboard containment restores focus after Escape",
    "reconnect adopts peer values without stale autosave overwrite",
  ]) assert.ok(source.includes(`test("earlier transfer: ${title}"`));
});

test("mixed-engine configs cannot apply the Chromium executable to WebKit", () => {
  for (const name of ["phone", "reduced-motion"]) {
    const config = readFileSync(new URL(
      `../../artifacts/run-calculator/playwright.${name}.config.ts`, import.meta.url,
    ), "utf8");
    const globalUse = config.slice(config.indexOf("  use: {"), config.indexOf("  projects: ["));
    assert.doesNotMatch(globalUse, /executablePath/, `${name}: global binary overrides every engine`);
    assert.match(config.slice(config.indexOf("  projects: [")), /PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH/);
    assert.match(config, /webkitLaunchOptions\(\)/);
  }
});

test("bounded workload coverage owns an isolated database and retains only synthetic metrics", () => {
  const source = read("ci.yml");
  assert.match(source, /pg_config --bindir/);
  assert.match(source, /run: node scripts\/src\/run-api-load-workload\.mjs/);
  assert.match(source, /path: generated-artifacts\/api-load-workload\/metrics\.json/);
  const runner = readFileSync(new URL("./run-api-load-workload.mjs", import.meta.url), "utf8");
  assert.match(runner, /Refusing to run the API workload test in a production environment/);
  assert.match(runner, /API_LOAD_TEST_DISPOSABLE_DB: "1"/);
  assert.match(runner, /await stopPostgres\(\)/);
});

test("CSP tests trust their disposable CA without disabling TLS validation", () => {
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.csp-production.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /process\.env\.NODE_EXTRA_CA_CERTS = trustedBundlePath/);
  assert.match(config, /process\.env\.CSP_TRUST_DISPOSABLE_CA === "1"/);
  assert.match(config, /process\.env\.GITHUB_ACTIONS !== "true"/);
  assert.match(config, /process\.platform !== "linux"/);
  assert.match(config, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(config, /NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']0/);
  assert.match(read("playwright.yml"), /matrix\.config == 'csp-production' && '1' \|\| '0'/);
});

test("browser shards retain independent database services and failure artifacts", () => {
  const source = read("playwright.yml");
  for (let n = 1; n <= 4; n++) {
    assert.ok(BROWSER_CI_LANES.some((lane) => lane.shard === `${n}/4`));
  }
  assert.match(source, /fail-fast: false/);
  assert.match(source, /image: public\.ecr\.aws\/docker\/library\/postgres:16/);
  assert.match(source, /POSTGRES_DB: run_calc_e2e/);
  assert.match(source, /E2E_APPROVED_DESTRUCTIVE_MODE: "1"/);
  assert.match(source, /if: always\(\)/);
  assert.match(source, /--trace=retain-on-failure/);
  assert.match(source, /name: playwright-\$\{\{ matrix\.lane \}\}-evidence/);
  assert.match(source, /Restore versioned Playwright browser cache/);
  assert.match(source, /Use Ubuntu feeds for browser dependency setup/);
  assert.match(source, /packages\.microsoft\.com/);
  assert.match(source, /hashFiles\('pnpm-lock\.yaml'\)/);
  assert.match(source, /Build publish assets required by full-browser startup coverage/);
  assert.match(source, /if: matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci'/);
  assert.match(source, /PLAYWRIGHT_HTML_OUTPUT_DIR: \$\{\{ matrix\.config == 'webkit-ci' && 'playwright-report\/ci-webkit'/);
  assert.match(source, /Install lane browser engines and verify cached revisions/);
  assert.match(source, /matrix\.browsers/);
  assert.match(source, /matrix: \$\{\{ fromJSON\(needs\.browser-matrix\.outputs\.matrix\) \}\}/);
  assert.match(source, /Verify complete Chromium shard inventory/);
  assert.match(source, /PWTEST_SHARD_WEIGHTS: "19:3:14:14"/);
  assert.match(source, /matrix\.lane == 'chromium-1'/);
  assert.match(source, /Select complete browser lanes/);
  assert.match(source, /browser-ci-matrix\.mjs/);
  for (const lane of BROWSER_CI_LANES) {
    assert.ok(lane.browsers, `${lane.lane}: required engines must be explicit`);
    assert.ok(lane.browser_cache, `${lane.lane}: cache grouping must be explicit`);
  }
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.ci.config.ts", import.meta.url,
  ), "utf8");
  assert.match(config, /workers: 1/);
  assert.match(config, /Keep the CI runner concurrency unchanged/);
  const mixPlan = readFileSync(new URL(
    "../../artifacts/run-calculator/e2e/mix-plan.spec.ts", import.meta.url,
  ), "utf8");
  assert.match(mixPlan, /test\.describe\.parallel\("Mix Plan/);
  assert.match(mixPlan, /test\.beforeEach\(async \(\) => \{[\s\S]*?DELETE FROM daily_sync/);
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  assert.equal(packageJson.scripts["check:e2e:ci-shards"], "node scripts/check-ci-shards.mjs");
  const inventoryScript = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/check-ci-shards.mjs", import.meta.url,
  ), "utf8");
  assert.match(inventoryScript, /--list/);
  assert.match(inventoryScript, /ciShardArguments/);
  assert.match(inventoryScript, /exactly once/);
});

test("full Playwright WebKit uses the reviewed Chromium inventory and measured shards", () => {
  const workflow = read("playwright.yml");
  const webkitLanes = browserCiMatrix("webkit-calibration").include;
  for (let shard = 1; shard <= 4; shard += 1) {
    assert.ok(webkitLanes.some((lane) =>
      lane.lane === `webkit-full-${shard}`
      && lane.config === "webkit-ci"
      && lane.shard === `${shard}/4`
      && lane.browsers === "webkit"
      && lane.shard_strategy === "builtin",
    ));
  }
  assert.ok(browserCiMatrix("full-browsers").include.some((lane) => lane.lane === "chromium-1"));
  assert.ok(browserCiMatrix("full-browsers").include.some((lane) => lane.lane === "webkit-full-1"));
  assert.match(workflow, /webkit-calibration/);
  assert.match(workflow, /full-browsers/);
  assert.match(workflow, /cold_browser_cache/);
  assert.match(workflow, /CI_WEBKIT_SHARD_STRATEGY/);
  assert.match(workflow, /matrix\.shard_strategy \|\| 'measured'/);
  assert.match(workflow, /webkit-shard-selection\.mjs/);
  assert.match(workflow, /check:e2e:ci-webkit-shards/);
  assert.match(workflow, /Summarize browser coverage, reliability, and timing/);
  assert.match(workflow, /ubuntu24\.04-node26-\$\{\{ hashFiles\('pnpm-lock\.yaml'\) \}\}-\$\{\{ matrix\.browser_cache \}\}-v1/);
  assert.match(workflow, /ubuntu24\.04-node26-\$\{\{ hashFiles\('pnpm-lock\.yaml'\) \}\}-\$\{\{ matrix\.browser_cache \}\}-/);
  assert.match(workflow, /if: \$\{\{ !inputs\.cold_browser_cache \}\}/);
  assert.match(workflow, /actions\/cache\/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/);
  assert.match(workflow, /actions\/cache\/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/);
  const webkitConfig = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.webkit-ci.config.ts", import.meta.url,
  ), "utf8");
  assert.match(webkitConfig, /projects:\s*\[\s*\{\s*name: "webkit"/);
  assert.match(webkitConfig, /browserCiCalibration/);
  const selection = readFileSync(new URL(
    "../../artifacts/run-calculator/scripts/webkit-shard-selection.mjs", import.meta.url,
  ), "utf8");
  assert.match(selection, /manifest\.shards/);
  assert.match(selection, /measured/);
});

test("browser matrix scopes preserve all routine lanes and isolate calibration", () => {
  assert.equal(BROWSER_CI_LANES.length, 34);
  assert.equal(new Set(BROWSER_CI_LANES.map((lane) => lane.lane)).size, 34);

  const full = browserCiMatrix("full-browsers").include;
  assert.equal(full.length, 8);
  assert.equal(full.filter((lane) => lane.config === "ci").length, 4);
  assert.equal(full.filter((lane) => lane.config === "webkit-ci").length, 4);
  assert.deepEqual(full.map((lane) => lane.config), [
    "ci", "webkit-ci", "ci", "webkit-ci", "ci", "webkit-ci", "ci", "webkit-ci",
  ]);
  assert.ok(full.every((lane) => lane.shard));

  const calibration = browserCiMatrix("webkit-calibration").include;
  assert.equal(calibration.length, 4);
  assert.ok(calibration.every((lane) =>
    lane.config === "webkit-ci" && lane.shard_strategy === "builtin",
  ));
  assert.equal(browserCiMatrix("all").include.length, 34);
  assert.throws(() => browserCiMatrix("unknown"), /Unknown browser CI scope/u);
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
  const packageJson = JSON.parse(readFileSync(new URL(
    "../../artifacts/run-calculator/package.json", import.meta.url,
  ), "utf8"));
  const config = readFileSync(new URL(
    "../../artifacts/run-calculator/playwright.home-opening-measurement.config.ts",
    import.meta.url,
  ), "utf8");
  const command = packageJson.scripts["test:e2e:home-opening-measurement"];

  const homeOpening = BROWSER_CI_LANES.find((lane) => lane.lane === "home-opening");
  assert.equal(homeOpening?.config, "home-opening-measurement");
  const workflow = read("playwright.yml");
  assert.match(workflow, /POSTGRES_DB: run_calc_e2e/);
  assert.match(workflow, /pnpm run test:e2e:home-opening-measurement/);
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

test("scheduled production backup workflow is opt-in gated, non-cancelling, and never uploads backup artifacts", () => {
  const source = read("production-backup.yml");
  assert.match(source, /vars\.PRODUCTION_BACKUP_ENABLED == 'true'/);
  assert.match(source, /cancel-in-progress: false/);
  assert.match(source, /cron: "0 3 \* \* \*"/);
  assert.match(source, /cron: "0 5 \* \* \*"/);
  assert.match(source, /node scripts\/src\/postgres-backup-offsite\.mjs run/);
  assert.match(source, /node scripts\/src\/postgres-backup-offsite\.mjs check-health/);
  assert.doesNotMatch(source, /upload-artifact/);
  assert.doesNotMatch(source, /--passphrase/);
});
