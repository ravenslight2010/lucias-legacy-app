import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { reducedMotionHarness } from "../../artifacts/run-calculator/e2e/reduced-motion-harness.mjs";
import {
  MIX_PLAN_SPEC,
  planChromiumShardTests,
} from "../../artifacts/run-calculator/scripts/chromium-shard-selection.mjs";
import { REQUIRED_GATES } from "./automated-readiness.mjs";
import { BROWSER_CI_LANES, browserCiMatrix } from "./browser-ci-matrix.mjs";

const workflowDirectory = new URL("../../.github/workflows/", import.meta.url);
const read = (name) => readFileSync(new URL(name, workflowDirectory), "utf8");
const focusedWorkflowFiles = [
  "ci.yml",
  "playwright.yml",
  "security.yml",
  "mobile-platforms.yml",
  "api-load-workload.yml",
];

function assertWorkflowGuidanceMatchesDefinitions(
  sourceGuidance,
  workflowSources,
) {
  const guidance = sourceGuidance.replace(/\s+/g, " ");
  const focusedGuidance = guidance.slice(
    guidance.indexOf("Use the focused workflows for diagnosis:"),
    guidance.indexOf("A focused run is diagnostic evidence only;"),
  );
  const readinessSource = workflowSources["readiness.yml"];
  const readinessGuidance = guidance.slice(
    guidance.indexOf("Use **Legacy automated readiness**"),
    guidance.indexOf("Use the focused workflows for diagnosis:"),
  );
  const readinessFiles = [
    ...readinessSource.matchAll(
      /uses: \.\/\.github\/workflows\/([a-z-]+\.yml)/g,
    ),
  ]
    .map((match) => match[1])
    .sort();
  const documentedFocusedFiles = [
    ...focusedGuidance.matchAll(/\.github\/workflows\/([a-z-]+\.yml)/g),
  ]
    .map((match) => match[1])
    .sort();

  assert.deepEqual(
    readinessFiles,
    [...focusedWorkflowFiles].sort(),
    "Readiness must keep the five documented reusable workflows",
  );
  assert.deepEqual(
    documentedFocusedFiles,
    readinessFiles,
    "Focused workflow guidance must cover exactly readiness's reusable workflows",
  );
  assert.match(guidance, /Legacy automated readiness/);
  assert.match(readinessSource, /^name: Legacy automated readiness$/m);
  assert.match(
    readinessSource,
    /^  workflow_dispatch:/m,
    "Complete readiness guidance requires manual dispatch",
  );
  assert.match(readinessGuidance, /manual dispatch/);
  assert.match(focusedGuidance, /manually dispatched|manually dispatch/);

  const focusedDefinitions = focusedWorkflowFiles.map((file) => {
    const source = workflowSources[file];
    const name = /^name:\s*(.+)$/m.exec(source)?.[1];
    assert.ok(name, `${file}: workflow must have a name`);
    assert.ok(
      focusedGuidance.includes(`\`${name}\``),
      `${file}: document the workflow name "${name}"`,
    );
    assert.match(
      source,
      /^  workflow_dispatch:(?:\s|$)/m,
      `${file}: focused workflow guidance requires manual dispatch`,
    );
    return { file, source };
  });

  const documentedInputNames = [
    ...focusedGuidance.matchAll(/`([a-z][a-z0-9_-]*)`/g),
  ].map((match) => match[1]);
  for (const { file, source } of focusedDefinitions) {
    const sectionStart = source.search(/^  workflow_dispatch:/m);
    const nextTopLevelKey = source
      .slice(sectionStart)
      .search(/^(?![ \t#\n])[\w-]+:/m);
    const dispatch = source.slice(
      sectionStart,
      nextTopLevelKey < 0 ? undefined : sectionStart + nextTopLevelKey,
    );
    const inputNames = [
      ...dispatch.matchAll(/^      ([a-z][a-z0-9_-]*):\s*$/gm),
    ].map((match) => match[1]);

    if (file === "ci.yml") {
      const input = "run_windows_installer_acceptance";
      assert.ok(
        documentedInputNames.includes(input),
        "Document CI's manual installer input by name",
      );
      assert.ok(
        inputNames.includes(input),
        "CI must retain its documented manual installer input",
      );
      assert.match(
        dispatch,
        new RegExp(
          `^      ${input}:\\n        description: [^\\n]+\\n        type: boolean\\n        required: true\\n        default: false`,
          "m",
        ),
      );
    }
    if (file === "playwright.yml") {
      assert.ok(
        documentedInputNames.includes("suite"),
        "Document Playwright's manual suite input by name",
      );
      assert.ok(
        inputNames.includes("suite"),
        "Playwright must retain its documented suite input",
      );
      assert.match(dispatch, /^      suite:\n[\s\S]*?^        options:/m);
    }
  }
}

function assertPlaywrightSuiteOptionsAreRouted(source) {
  const suiteInput = /^      suite:[ \t]*\r?\n([\s\S]*?)(?=^      [a-z][a-z0-9_-]*:[ \t]*$|^[^\s#])/m
    .exec(source);
  assert.ok(suiteInput, "Playwright must define a manual suite input");
  const optionsMatch = /^        options:[ \t]*\[([^\]]*)\][ \t]*$/m.exec(suiteInput[1]);
  assert.ok(optionsMatch, "Playwright's manual suite input must declare its choices");

  const options = optionsMatch[1].split(",").map((option) =>
    option.trim().replace(/^(['"])(.*)\1$/, "$2"));
  assert.ok(options.length > 0 && options.every(Boolean), "Playwright suite choices must not be empty");
  assert.equal(new Set(options).size, options.length, "Playwright suite choices must be unique");

  for (const option of options) {
    const matrix = browserCiMatrix(option);
    assert.ok(Array.isArray(matrix.include) && matrix.include.length > 0,
      `Playwright suite "${option}" must route to at least one browser lane`);
  }
}

test("workflow actions are pinned and pull requests cannot use trusted-target execution", () => {
  for (const name of readdirSync(workflowDirectory).filter((name) =>
    name.endsWith(".yml"),
  )) {
    const source = read(name);
    assert.doesNotMatch(source, /pull_request_target/);
    assert.match(source, /permissions:\s*\n\s+contents: read/);
    for (const match of source.matchAll(/uses:\s+([^\s#]+)/g)) {
      if (/^\.\/\.github\/workflows\/[a-z-]+\.yml$/.test(match[1])) {
        assert.equal(
          name,
          "readiness.yml",
          "Only the readiness orchestrator may call local workflows",
        );
        assert.ok(
          readdirSync(workflowDirectory).includes(match[1].split("/").at(-1)),
        );
        continue;
      }
      assert.match(match[1], /@[a-f0-9]{40}$/, `${name}: unpinned action`);
    }
    assert.doesNotMatch(source, /continue-on-error:\s*true/);
  }
});

test("the app runtime and shared Node types stay aligned at Node 26", () => {
  const packageJson = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  );
  const workspace = readFileSync(
    new URL("../../pnpm-workspace.yaml", import.meta.url),
    "utf8",
  );
  const repl = readFileSync(new URL("../../.replit", import.meta.url), "utf8");
  const nvmrc = readFileSync(
    new URL("../../.nvmrc", import.meta.url),
    "utf8",
  ).trim();

  assert.match(packageJson.engines.node, /^>=26$/);
  assert.match(workspace, /^  '@types\/node': \^26\./m);
  assert.match(repl, /nodejs-26/);
  assert.match(nvmrc, /^26\./);

  for (const name of [
    "ci.yml",
    "playwright.yml",
    "security.yml",
    "mobile-platforms.yml",
    "production-backup.yml",
  ]) {
    const source = read(name);
    assert.match(
      source,
      /node-version: 26/,
      `${name}: Node.js setup must use 26`,
    );
    assert.doesNotMatch(
      source,
      /node-version: 24/,
      `${name}: stale Node.js 24 setup`,
    );
  }
  assert.match(read("playwright.yml"), /ubuntu24\.04-node26-/);
});

test("one automatic orchestrator runs all gates on pull requests and main", () => {
  const source = read("readiness.yml");
  assert.match(source, /pull_request:/);
  assert.match(source, /push:\s*\n\s+branches: \[main\]/);
  assert.match(source, /schedule:/);
  assert.match(
    source,
    /needs: \[workspace, security, browser, mobile, api-load\]/,
  );
  assert.match(source, /uses: \.\/\.github\/workflows\/api-load-workload\.yml/);
  assert.match(read("api-load-workload.yml"), /workflow_call:/);
  const needs = /needs: \[([^\]]+)\]/
    .exec(source)?.[1]
    .split(",")
    .map((name) => name.trim());
  assert.deepEqual(
    needs?.sort(),
    [...REQUIRED_GATES].sort(),
    "The summary evaluator must require every workflow dependency",
  );
  assert.match(source, /if: always\(\)/);
  assert.match(source, /READINESS_RESULTS: \$\{\{ toJSON\(needs\) \}\}/);
  assert.match(source, /run: node scripts\/src\/automated-readiness\.mjs/);
  for (const name of [
    "ci.yml",
    "security.yml",
    "playwright.yml",
    "mobile-platforms.yml",
    "api-load-workload.yml",
  ]) {
    assert.ok(source.includes(`uses: ./.github/workflows/${name}`));
    assert.match(read(name), /workflow_call:/);
    assert.doesNotMatch(
      read(name),
      /^  (?:pull_request|push|schedule):/m,
      "Do not duplicate expensive automatic runs",
    );
  }
});

test("workflow guidance matches readiness and focused workflow definitions", () => {
  const sourceGuidance = readFileSync(
    new URL("../../docs/automated-test-coverage.md", import.meta.url),
    "utf8",
  );
  const replitGuidance = readFileSync(
    new URL("../../replit.md", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  const readmeGuidance = readFileSync(
    new URL("../../README.md", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  const workflowSources = Object.fromEntries(
    ["readiness.yml", ...focusedWorkflowFiles].map((file) => [
      file,
      read(file),
    ]),
  );

  assertWorkflowGuidanceMatchesDefinitions(sourceGuidance, workflowSources);
  const readinessName = /^name:\s*(.+)$/m.exec(
    workflowSources["readiness.yml"],
  )?.[1];
  assert.ok(
    readmeGuidance.includes(`**${readinessName}**`),
    "README must use the actual readiness workflow name",
  );
  assert.ok(
    readmeGuidance.includes("manual dispatch"),
    "README must describe the readiness manual trigger",
  );
  assert.ok(
    replitGuidance.includes(`**${readinessName}**`),
    "replit.md must use the actual readiness workflow name",
  );
  assert.ok(replitGuidance.includes(".github/workflows/readiness.yml"));
  for (const file of focusedWorkflowFiles) {
    const name = /^name:\s*(.+)$/m.exec(workflowSources[file])?.[1];
    assert.ok(
      replitGuidance.includes(name),
      `replit.md must name the focused workflow "${name}"`,
    );
  }
  assert.ok(replitGuidance.includes("run_windows_installer_acceptance"));
  assert.ok(replitGuidance.includes("`suite` input"));

  assert.throws(
    () =>
      assertWorkflowGuidanceMatchesDefinitions(sourceGuidance, {
        ...workflowSources,
        "readiness.yml": workflowSources["readiness.yml"].replace(
          "    uses: ./.github/workflows/ci.yml\n",
          "",
        ),
      }),
    /Readiness must keep the five documented reusable workflows/,
  );
  assert.throws(
    () =>
      assertWorkflowGuidanceMatchesDefinitions(sourceGuidance, {
        ...workflowSources,
        "security.yml": workflowSources["security.yml"].replace(
          "  workflow_dispatch:\n",
          "",
        ),
      }),
    /focused workflow guidance requires manual dispatch/,
  );
  assert.throws(
    () =>
      assertWorkflowGuidanceMatchesDefinitions(sourceGuidance, {
        ...workflowSources,
        "ci.yml": workflowSources["ci.yml"].replace(
          "  workflow_dispatch:\n    inputs:\n      run_windows_installer_acceptance:\n",
          "  workflow_dispatch:\n    inputs:\n",
        ),
      }),
    /CI must retain its documented manual installer input/,
  );
  assert.throws(
    () =>
      assertWorkflowGuidanceMatchesDefinitions(sourceGuidance, {
        ...workflowSources,
        "playwright.yml": workflowSources["playwright.yml"].replace(
          "      suite:\n",
          "",
        ),
      }),
    /Playwright must retain its documented suite input/,
  );
});

test("Firefox runs the isolated authenticated lifecycle and reconnect scenarios", () => {
  const source = read("playwright.yml");
  assert.deepEqual(
    BROWSER_CI_LANES.find((lane) => lane.lane === "firefox"),
    {
      lane: "firefox",
      config: "firefox",
      browsers: "firefox",
      browser_cache: "firefox",
    },
  );
  assert.match(
    source,
    /playwright install --with-deps \$\{\{ matrix\.browsers \}\}/,
  );
  const config = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.firefox.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(config, /testMatch: "release-webkit-smoke.spec.ts"/);
  assert.match(config, /releaseBrowserWebServers\(\)/);
  assert.match(config, /Desktop Firefox/);
  assert.match(config, /width: 390/);
  assert.match(config, /retries: 0/);
});

test("every Playwright lane cache group covers exactly its declared engines", () => {
  const scopes = [
    "all",
    "full-browsers",
    "webkit",
    "webkit-calibration",
    "full-browser-diagnostics",
    "webkit-dialog-speed-diagnostic",
    "baseline-repairs",
    "manager-diagnostic",
    "sync-diagnostic",
    "pwa-diagnostic",
    "visual-baselines",
  ];

  for (const scope of scopes) {
    for (const lane of browserCiMatrix(scope).include) {
      const engines = lane.browsers.trim().split(/\s+/).sort();
      const cacheEngines = lane.browser_cache.split("-").sort();
      assert.deepEqual(
        cacheEngines,
        engines,
        `${scope}/${lane.lane}: browser cache group must match installed engines`,
      );
    }
  }
});

test("toolchain changes run an isolated cold Chromium and WebKit setup smoke", () => {
  const source = read("playwright.yml");
  const detection = source.slice(
    source.indexOf("Detect browser toolchain or runner changes"),
    source.indexOf("Check browser orchestration and streaming throttle"),
  );
  assert.match(detection, /git diff --name-only/);
  assert.match(detection, /EVENT_NAME" == "schedule"/);
  for (const input of [
    "pnpm-lock\\.yaml",
    "package\\.json",
    "pnpm-workspace\\.yaml",
    "\\.nvmrc",
    "\\.github/workflows/playwright\\.yml",
    "artifacts/run-calculator/package\\.json",
    "artifacts/run-calculator/playwright",
  ])
    assert.ok(
      detection.includes(input),
      `missing cold-smoke trigger path ${input}`,
    );

  const smoke = source.slice(
    source.indexOf("  cold-browser-setup:"),
    source.indexOf("  browser-regressions:"),
  );
  assert.match(smoke, /needs: browser-matrix/);
  assert.match(smoke, /cold-browser-smoke == 'true'/);
  assert.match(smoke, /runs-on: ubuntu-24\.04/);
  assert.match(smoke, /timeout-minutes: 20/);
  assert.match(
    smoke,
    /PLAYWRIGHT_BROWSERS_PATH=\$RUNNER_TEMP\/playwright-cold-browsers.*\$GITHUB_ENV/s,
  );
  assert.match(smoke, /rm -rf "\$PLAYWRIGHT_BROWSERS_PATH"/);
  assert.match(smoke, /playwright install --with-deps chromium webkit/);
  assert.match(smoke, /pnpm run check:e2e:browser-install/);
  assert.match(smoke, /Cold browser setup: \$result/);
  assert.doesNotMatch(smoke, /actions\/cache\/restore/);
  assert.doesNotMatch(smoke, /actions\/cache\/save/);

  const packageJson = JSON.parse(
    readFileSync(
      new URL("../../artifacts/run-calculator/package.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    packageJson.scripts["check:e2e:browser-install"],
    "node scripts/check-browser-install.mjs",
  );
  const launcher = readFileSync(
    new URL(
      "../../artifacts/run-calculator/scripts/check-browser-install.mjs",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(launcher, /\["Chromium", chromium\]/);
  assert.match(launcher, /\["WebKit", webkit\]/);
  assert.match(launcher, /engine\.launch\(\{ headless: true \}\)/);
  assert.match(launcher, /browser\.version\(\)/);
});

test("earlier responsive, focus, peer-recovery and runtime-error ports run automatically", () => {
  assert.deepEqual(
    BROWSER_CI_LANES.find((lane) => lane.lane === "legacy-transfer"),
    {
      lane: "legacy-transfer",
      config: "legacy-transfer",
      browsers: "chromium",
      browser_cache: "chromium",
    },
  );
  assert.match(
    read("playwright.yml"),
    /legacy-ci-guards\.mjs --\s+pnpm exec playwright test/,
  );
  assert.match(
    read("security.yml"),
    /node scripts\/src\/legacy-ci-guards\.mjs/,
  );
  const config = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.legacy-transfer.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(config, /testMatch: "release-webkit-smoke.spec.ts"/);
  assert.match(config, /grep: \/earlier transfer:\//);
  const source = readFileSync(
    new URL(
      "../../artifacts/run-calculator/e2e/release-webkit-smoke.spec.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(source, /page\.on\("pageerror"/);
  assert.match(source, /"Uncaught browser exceptions"/);
  for (const title of [
    "station workspaces fit six widths and expose named controls",
    "settings keyboard containment restores focus after Escape",
    "reconnect adopts peer values without stale autosave overwrite",
  ])
    assert.ok(source.includes(`test("earlier transfer: ${title}"`));
});

test("mixed-engine configs cannot apply the Chromium executable to WebKit", () => {
  for (const name of ["phone", "reduced-motion"]) {
    const config = readFileSync(
      new URL(
        `../../artifacts/run-calculator/playwright.${name}.config.ts`,
        import.meta.url,
      ),
      "utf8",
    );
    const globalUse = config.slice(
      config.indexOf("  use: {"),
      config.indexOf("  projects: ["),
    );
    assert.doesNotMatch(
      globalUse,
      /executablePath/,
      `${name}: global binary overrides every engine`,
    );
    assert.match(
      config.slice(config.indexOf("  projects: [")),
      /PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH/,
    );
    assert.match(config, /webkitLaunchOptions\(\)/);
  }
});

test("bounded workload coverage owns an isolated database and retains only synthetic metrics", () => {
  const source = read("ci.yml");
  assert.match(source, /pg_config --bindir/);
  assert.match(source, /run: node scripts\/src\/run-api-load-workload\.mjs/);
  assert.match(
    source,
    /path: generated-artifacts\/api-load-workload\/metrics\.json/,
  );
  const runner = readFileSync(
    new URL("./run-api-load-workload.mjs", import.meta.url),
    "utf8",
  );
  assert.match(
    runner,
    /Refusing to run the API workload test in a production environment/,
  );
  assert.match(runner, /API_LOAD_TEST_DISPOSABLE_DB: "1"/);
  assert.match(runner, /await stopPostgres\(\)/);
});

test("CSP tests trust their disposable CA without disabling TLS validation", () => {
  const config = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.csp-production.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(config, /process\.env\.NODE_EXTRA_CA_CERTS = trustedBundlePath/);
  assert.match(config, /process\.env\.CSP_TRUST_DISPOSABLE_CA === "1"/);
  assert.match(config, /process\.env\.GITHUB_ACTIONS !== "true"/);
  assert.match(config, /process\.platform !== "linux"/);
  assert.match(config, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(config, /NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*["']0/);
  assert.match(
    read("playwright.yml"),
    /matrix\.config == 'csp-production' && '1' \|\| '0'/,
  );
});

test("browser shards retain isolated data and safe failure evidence", () => {
  const source = read("playwright.yml");
  assert.match(source, /fromJSON\(needs\.browser-matrix\.outputs\.matrix\)/);
  for (let n = 1; n <= 4; n++) {
    assert.deepEqual(
      BROWSER_CI_LANES.find((lane) => lane.lane === `chromium-${n}`),
      {
        lane: `chromium-${n}`,
        config: "ci",
        shard: `${n}/4`,
        browsers: "chromium",
        browser_cache: "chromium",
      },
    );
    assert.deepEqual(
      BROWSER_CI_LANES.find((lane) => lane.lane === `webkit-full-${n}`),
      {
        lane: `webkit-full-${n}`,
        config: "webkit-ci",
        shard: `${n}/4`,
        browsers: "webkit",
        browser_cache: "webkit",
        shard_strategy: "measured",
      },
    );
  }
  assert.deepEqual(
    BROWSER_CI_LANES.find((lane) => lane.lane === "compatibility"),
    {
      lane: "compatibility",
      config: "compatibility",
      browsers: "chromium webkit",
      browser_cache: "chromium-webkit",
    },
  );
  assert.match(source, /fail-fast: false/);
  assert.match(source, /image: postgres:16/);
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
  assert.match(
    source,
    /actions\/cache\/restore@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/,
  );
  assert.match(
    source,
    /actions\/cache\/save@55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6\.1\.0/,
  );
  assert.match(source, /Use Ubuntu feeds for browser dependency setup/);
  assert.match(
    source,
    /^\s+if sudo grep -q "packages\.microsoft\.com" "\$source"; then$/m,
  );
  assert.match(source, /hashFiles\('pnpm-lock\.yaml'\)/);
  assert.match(
    source,
    /Build publish assets required by full-browser startup coverage/,
  );
  assert.match(
    source,
    /if: matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci'/,
  );
  assert.match(
    source,
    /PLAYWRIGHT_HTML_OUTPUT_DIR: \$\{\{ matrix\.config == 'webkit-ci' && 'playwright-report\/ci-webkit'/,
  );
  assert.match(
    source,
    /Install lane browser engines and verify cached revisions/,
  );
  assert.match(source, /matrix\.browsers/);
  assert.match(source, /Verify complete Chromium shard inventory/);
  assert.match(source, /Verify complete Playwright WebKit shard inventory/);
  assert.match(
    source,
    /node scripts\/chromium-shard-selection\.mjs "\$LANE_SHARD"/,
  );
  assert.doesNotMatch(source, /PWTEST_SHARD_WEIGHTS/);
  assert.match(source, /matrix\.lane == 'chromium-1'/);
  assert.match(source, /Select complete lanes for this run/);
  assert.match(source, /browser-ci-matrix\.mjs/);
  assert.equal(BROWSER_CI_LANES.length, 33);
  assert.equal(new Set(BROWSER_CI_LANES.map((lane) => lane.lane)).size, 33);
  for (const lane of BROWSER_CI_LANES) {
    assert.ok(lane.browsers, `${lane.lane}: required engines must be explicit`);
    assert.ok(
      lane.browser_cache,
      `${lane.lane}: cache grouping must be explicit`,
    );
  }
  const config = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.ci.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(config, /workers: 1/);
  assert.match(config, /Keep the CI runner concurrency unchanged/);
  const baseConfig = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(baseConfig, /screenshot: "only-on-failure"/);
  assert.match(baseConfig, /trace: "retain-on-failure"/);
  for (const name of [
    "playwright.android-chrome-device.config.ts",
    "playwright.ios-safari-pwa.config.ts",
  ]) {
    const deviceConfig = readFileSync(
      new URL(`../../artifacts/run-calculator/${name}`, import.meta.url),
      "utf8",
    );
    assert.match(
      deviceConfig,
      /trace: process\.env\.CI \? "off" : "retain-on-failure"/,
    );
  }
  const mixPlan = readFileSync(
    new URL(
      "../../artifacts/run-calculator/e2e/mix-plan.spec.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(mixPlan, /test\.describe\.parallel\("Mix Plan/);
  assert.match(
    mixPlan,
    /test\.beforeEach\(async \(\) => \{[\s\S]*?DELETE FROM daily_sync/,
  );
  const packageJson = JSON.parse(
    readFileSync(
      new URL("../../artifacts/run-calculator/package.json", import.meta.url),
      "utf8",
    ),
  );
  assert.equal(
    packageJson.scripts["check:e2e:ci-shards"],
    "node scripts/check-ci-shards.mjs",
  );
  assert.equal(
    packageJson.scripts["check:e2e:ci-webkit-shards"],
    "CI_BROWSER_ENGINE=webkit node scripts/check-ci-shards.mjs",
  );
  const inventoryScript = readFileSync(
    new URL(
      "../../artifacts/run-calculator/scripts/check-ci-shards.mjs",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(inventoryScript, /--list/);
  assert.match(inventoryScript, /ciShardArguments/);
  assert.match(inventoryScript, /buildChromiumShardLists/);
  assert.match(inventoryScript, /isBuiltinWebkitCalibration/);
  assert.match(
    source,
    /selection="\$\(node scripts\/webkit-shard-selection\.mjs/,
  );
  assert.match(
    source,
    /selection="\$\(node scripts\/chromium-shard-selection\.mjs/,
  );
  assert.match(
    source,
    /CI_WEBKIT_SHARD_STRATEGY: \$\{\{ matrix\.shard_strategy \|\| 'measured' \}\}/,
  );
  assert.match(inventoryScript, /playwright\.config\.ts/);
  assert.match(inventoryScript, /playwright\.webkit-ci\.config\.ts/);
  assert.match(inventoryScript, /exactly once/);
  assert.match(inventoryScript, /FULL_BROWSER_CI_ONLY_CASE_IDENTITIES/);
  const webkitConfig = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.webkit-ci.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const chromiumCiConfig = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.ci.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(webkitConfig, /playwright\.ci\.config/);
  assert.match(webkitConfig, /webkitLaunchOptions/);
  assert.match(webkitConfig, /Desktop Safari/);
  assert.match(chromiumCiConfig, /ci-results\.json/);
  assert.match(webkitConfig, /ci-webkit-results\.json/);
  assert.match(source, /id: browser-cache/);
  assert.match(source, /PLAYWRIGHT_CACHE_MATCHED_KEY/);
  assert.match(source, /Summarize browser coverage, reliability, and timing/);
  assert.match(
    source,
    /name: Summarize browser coverage, reliability, and timing[\s\S]*?CI_WEBKIT_SHARD_STRATEGY: \$\{\{ matrix\.shard_strategy \|\| 'measured' \}\}/,
  );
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
  assert.match(
    browserCacheBlock,
    /restore-keys:[\s\S]*matrix\.browser_cache \}\}-/,
  );
  assert.match(browserCacheBlock, /same lockfile, runner, and browser group/);
  const restoreKey = /^          key: (.+)$/m.exec(browserCacheBlock)?.[1];
  assert.ok(restoreKey, "browser cache restore must declare a cache key");
  assert.ok(
    restoreKey.includes("${{ matrix.browser_cache }}"),
    "browser cache restore must use the lane's matrix cache group",
  );
  const saveStart = source.indexOf("Save verified Playwright browser downloads");
  const saveEnd = source.indexOf("Set the Playwright Chromium executable", saveStart);
  const browserCacheSaveBlock = source.slice(saveStart, saveEnd);
  const saveKey = /^          key: (.+)$/m.exec(browserCacheSaveBlock)?.[1];
  assert.ok(saveKey, "browser cache save must declare a cache key");
  assert.ok(
    saveKey.includes("${{ matrix.browser_cache }}"),
    "browser cache save must use the lane's matrix cache group",
  );
  assert.equal(
    saveKey,
    restoreKey,
    "browser cache restore and save must use the same matrix-scoped key",
  );
  const resultReporter = readFileSync(
    new URL(
      "../../artifacts/run-calculator/scripts/report-ci-browser-results.mjs",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(resultReporter, /Shard wall time/);
  assert.match(resultReporter, /Sum of test-attempt time/);
  assert.match(resultReporter, /summary\.skippedReasons/);
  assert.match(resultReporter, /Browser setup cache/);
  assert.match(resultReporter, /"--reporter=list"/);
  assert.ok(
    read("ci.yml").includes(
      "--reporter=default --reporter=json --outputFile.json=../../generated-artifacts/vitest/web-unit-linux.json",
    ),
  );
  assert.match(read("ci.yml"), /Summarize skipped workspace tests/);
});

test("Chromium shard selection spreads Mix Plan cases without changing other assignments", () => {
  const mixPlan = Array.from(
    { length: 8 },
    (_, index) => `${MIX_PLAN_SPEC} :: Mix Plan case ${index + 1}`,
  );
  const others = [
    "artifacts/run-calculator/e2e/alpha.spec.ts :: alpha",
    "artifacts/run-calculator/e2e/beta.spec.ts :: beta",
    "artifacts/run-calculator/e2e/gamma.spec.ts :: gamma",
    "artifacts/run-calculator/e2e/delta.spec.ts :: delta",
  ];
  const allTests = [...mixPlan, ...others];
  const baseShards = [
    [...mixPlan, others[0]],
    [others[1]],
    [others[2]],
    [others[3]],
  ];

  const planned = planChromiumShardTests({ allTests, baseShards });
  const mixPlanCounts = planned.map(
    (shard) =>
      shard.filter((identity) => identity.startsWith(`${MIX_PLAN_SPEC} :: `))
        .length,
  );
  assert.equal(mixPlanCounts.filter((count) => count > 0).length, 3);
  assert.equal(
    mixPlanCounts.reduce((sum, count) => sum + count, 0),
    mixPlan.length,
  );
  for (let index = 0; index < baseShards.length; index += 1) {
    assert.deepEqual(
      planned[index].filter(
        (identity) => !identity.startsWith(`${MIX_PLAN_SPEC} :: `),
      ),
      baseShards[index].filter(
        (identity) => !identity.startsWith(`${MIX_PLAN_SPEC} :: `),
      ),
    );
  }
  assert.equal(planned.flat().length, allTests.length);
  assert.deepEqual([...planned.flat()].sort(), [...allTests].sort());
});

test("bounded manual calibration retains every full-engine shard and routine CI retains all lanes", () => {
  assert.deepEqual(browserCiMatrix().include, BROWSER_CI_LANES);
  assert.deepEqual(browserCiMatrix("all").include, BROWSER_CI_LANES);
  assert.deepEqual(
    browserCiMatrix("full-browsers").include,
    BROWSER_CI_LANES.filter((lane) =>
      ["ci", "webkit-ci"].includes(lane.config),
    ),
  );
  assert.equal(browserCiMatrix("full-browsers").include.length, 8);
  assert.deepEqual(
    browserCiMatrix("full-browsers").include.map((lane) => lane.config),
    [
      "ci",
      "webkit-ci",
      "ci",
      "webkit-ci",
      "ci",
      "webkit-ci",
      "ci",
      "webkit-ci",
    ],
  );
  assert.deepEqual(
    browserCiMatrix("full-browsers")
      .include.slice(0, 4)
      .map((lane) => lane.lane),
    ["chromium-1", "webkit-full-1", "chromium-2", "webkit-full-2"],
    "the first runner wave should include both engines to limit added wall time",
  );
  assert.deepEqual(
    browserCiMatrix("webkit").include,
    BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci"),
  );
  assert.equal(browserCiMatrix("webkit").include.length, 4);
  const webkitCalibration = browserCiMatrix("webkit-calibration").include;
  assert.equal(webkitCalibration.length, 4);
  assert.ok(
    webkitCalibration.every((lane) => lane.shard_strategy === "builtin"),
  );
  assert.deepEqual(browserCiMatrix("pwa-diagnostic").include, [
    {
      ...BROWSER_CI_LANES.find((lane) => lane.config === "pwa"),
      lane: "pwa-worker-lifecycle-diagnostic",
      grep: "confirmed manual two-build handoff",
      projects: ["chromium", "phone-chromium", "tablet-portrait-chromium"],
      worker_diagnostics: true,
    },
  ]);
  assert.match(
    read("playwright.yml"),
    /PWA_WORKER_DIAGNOSTICS: \$\{\{ inputs\.suite == 'pwa-diagnostic'/,
  );
  assert.doesNotMatch(
    read("playwright.yml"),
    /PWA_WORKER_DIAGNOSTICS:.*baseline-repairs/,
  );
  assert.match(read("playwright.yml"), /args\+=\(--grep "\$LANE_TEST_GREP"\)/);
  assert.deepEqual(
    browserCiMatrix("manager-diagnostic").include.map((lane) => lane.config),
    ["ci", "webkit-ci"],
  );
  assert.ok(
    browserCiMatrix("manager-diagnostic").include.every(
      (lane) =>
        lane.diagnostic_spec === "e2e/manager-action-queue-stale.spec.ts",
    ),
  );
  const failureDiagnostics = browserCiMatrix(
    "full-browser-diagnostics",
  ).include;
  assert.deepEqual(
    failureDiagnostics.map((lane) => lane.lane),
    [
      "webkit-full-inventory-failure-diagnostics",
      "chromium-baseline-failure-diagnostics",
    ],
  );
  assert.ok(
    failureDiagnostics.every((lane) => lane.diagnostic_specs.length > 0),
  );
  assert.ok(
    failureDiagnostics[0].diagnostic_specs.includes(
      "e2e/screen-off-wake.spec.ts",
    ),
  );
  assert.ok(
    failureDiagnostics[1].diagnostic_specs.includes(
      "e2e/recipe-refresh-start-freeze.spec.ts",
    ),
  );
  assert.ok(
    failureDiagnostics[1].diagnostic_specs.includes(
      "e2e/home-deferred-panels.spec.ts",
    ),
  );
  assert.ok(
    failureDiagnostics[1].diagnostic_specs.includes(
      "e2e/sync-convergence.spec.ts",
    ),
  );
  assert.ok(
    failureDiagnostics[1].diagnostic_specs.includes(
      "e2e/visual-regression.spec.ts",
    ),
  );
  assert.match(
    failureDiagnostics[0].grep,
    /cheese recipe edits refresh pending runs/,
  );
  assert.match(
    failureDiagnostics[0].grep,
    /sauce recipe refresh stays with its original run/,
  );
  assert.match(
    failureDiagnostics[0].grep,
    /wake enforces reset epoch and client-date scope/,
  );
  assert.match(failureDiagnostics[1].grep, /Home opens each deferred panel/);
  assert.match(
    failureDiagnostics[1].grep,
    /desktop production states: live run/,
  );
  assert.match(
    read("playwright.yml"),
    /DIAGNOSTIC_SPECS: \$\{\{ join\(matrix\.diagnostic_specs, ' '\) \}\}/,
  );
  assert.match(
    read("playwright.yml"),
    /read -r -a diagnostic_specs <<< "\$DIAGNOSTIC_SPECS"/,
  );
  assert.match(
    read("playwright.yml"),
    /!matrix\.diagnostic_specs && \(matrix\.config == 'ci' \|\| matrix\.config == 'webkit-ci'\)/,
  );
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
      grep:
        "production, warehouse, QC, and management remain connected" +
        "|Floor Mode remains opaque and closable at 375x812" +
        "|focused sign-in fields stay reachable when the virtual keyboard reduces the viewport" +
        "|speed adjustment during a dough run stays aligned across screen wake",
    },
    {
      lane: "chromium-speed-cadence-diagnostic",
      config: "ci",
      browsers: "chromium",
      browser_cache: "chromium",
      diagnostic_specs: [
        "e2e/phone-layout.spec.ts",
        "e2e/screen-off-wake.spec.ts",
      ],
      grep:
        "focused sign-in fields stay reachable when the virtual keyboard reduces the viewport" +
        "|speed adjustment during a dough run stays aligned across screen wake",
    },
  ]);
  assert.deepEqual(browserCiMatrix("sync-diagnostic").include, [
    {
      ...BROWSER_CI_LANES.find((lane) => lane.config === "sync-convergence"),
      lane: "sync-recovery-phone-write-diagnostic",
      diagnostic_spec: "e2e/sync-convergence.spec.ts",
      grep: "measures canonical edit and foreground recovery latency",
      projects: ["phone-chromium", "tablet-landscape-chromium"],
    },
  ]);
  const calibration = browserCiMatrix("webkit-calibration").include;
  const routineWebkit = BROWSER_CI_LANES.filter(
    (lane) => lane.config === "webkit-ci",
  );
  assert.equal(calibration.length, 4);
  assert.ok(
    calibration.every(
      (lane) =>
        lane.config === "webkit-ci" && lane.shard_strategy === "builtin",
    ),
  );
  assert.ok(routineWebkit.every((lane) => lane.shard_strategy === "measured"));
  assert.deepEqual(
    calibration.map(({ shard_strategy: _strategy, ...lane }) => lane),
    routineWebkit.map(({ shard_strategy: _strategy, ...lane }) => lane),
  );
  const captures = browserCiMatrix("visual-baselines").include;
  assert.equal(captures.length, 2);
  assert.deepEqual(
    captures.map((lane) => lane.config),
    ["ci", "webkit-ci"],
  );
  assert.ok(captures.every((lane) => lane.baseline_capture && !lane.shard));
  assert.ok(browserCiMatrix().include.every((lane) => !lane.baseline_capture));
  const repairs = browserCiMatrix("baseline-repairs").include;
  assert.equal(repairs.length, 9);
  assert.equal(repairs.filter((lane) => !lane.diagnostic_spec).length, 7);
  assert.ok(
    repairs
      .filter((lane) => !lane.diagnostic_spec)
      .every((lane) => BROWSER_CI_LANES.includes(lane) && !lane.shard),
  );
  assert.deepEqual(
    repairs.filter((lane) => lane.diagnostic_spec).map((lane) => lane.config),
    ["ci", "webkit-ci"],
  );
  assert.throws(
    () => browserCiMatrix("chromium-1"),
    /Unknown browser CI scope/,
  );
  assert.match(
    read("playwright.yml"),
    /BROWSER_SUITE: \$\{\{ inputs\.suite \|\| 'all' \}\}/,
  );
  assert.match(read("playwright.yml"), /!matrix\.baseline_capture/);
  assert.match(
    read("playwright.yml"),
    /args\+=\(e2e\/visual-regression\.spec\.ts --update-snapshots\)/,
  );
});

test("every manual Playwright suite choice reaches a routed browser lane", () => {
  const source = read("playwright.yml");
  assertPlaywrightSuiteOptionsAreRouted(source);

  const addedOption = source.replace(
    "options: [all,",
    "options: [unrouted-suite, all,",
  );
  assert.notEqual(addedOption, source, "mutation must add an option to workflow_dispatch");
  assert.throws(() => assertPlaywrightSuiteOptionsAreRouted(addedOption),
    /Unknown browser CI scope: unrouted-suite/);

  const renamedOption = source.replace("webkit-calibration", "webkit-calibration-renamed");
  assert.notEqual(renamedOption, source, "mutation must rename a declared suite option");
  assert.throws(() => assertPlaywrightSuiteOptionsAreRouted(renamedOption),
    /Unknown browser CI scope: webkit-calibration-renamed/);
});

test("CSP checks trust a disposable CA without disabling certificate verification", () => {
  const config = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.csp-production.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(config, /ignoreHTTPSErrors: false/);
  assert.doesNotMatch(
    config,
    /ignoreHTTPSErrors: true|NODE_TLS_REJECT_UNAUTHORIZED/,
  );
  assert.match(config, /NODE_EXTRA_CA_CERTS = trustedBundlePath/);
  assert.match(config, /process\.env\.GITHUB_ACTIONS !== "true"/);
  assert.match(config, /process\.platform !== "linux"/);
  assert.match(config, /removeDisposableSystemCa\(\)/);
  assert.match(
    read("playwright.yml"),
    /CSP_TRUST_DISPOSABLE_CA: \$\{\{ matrix\.config == 'csp-production'/,
  );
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
  for (const lane of [
    source.slice(source.indexOf("  linux:"), source.indexOf("  windows:")),
    source.slice(source.indexOf("  windows:")),
  ]) {
    assert.match(
      lane,
      /SESSION_SECRET: ci-only-disposable-session-key-not-for-production/,
    );
    assert.match(
      lane,
      /DATABASE_URL: postgresql:\/\/postgres:postgres@127\.0\.0\.1:5432\/run_calc_/,
    );
  }
});

test("Windows build dependencies are not excluded from the lock graph", () => {
  const source = readFileSync(
    new URL("../../pnpm-workspace.yaml", import.meta.url),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /"(?:lightningcss>lightningcss|@tailwindcss\/oxide>@tailwindcss\/oxide)-win32-x64-msvc":\s*["']-["']/,
  );
});

test("Windows CI tests installer lifecycle and SYSTEM startup recovery", () => {
  const workflow = read("ci.yml");
  const windows = workflow.slice(workflow.indexOf("  windows:"));
  assert.match(
    windows,
    /Build API and web app[\s\S]*?Test Windows installer lifecycle and loopback listeners/,
  );
  assert.match(
    windows,
    /powershell\.exe -NoProfile -ExecutionPolicy Bypass -File scripts\/legacy\/test-installer\.ps1/,
  );
  assert.match(windows, /node scripts\/src\/windows-host-smoke\.mjs/);
  assert.match(
    windows,
    /Simulate SYSTEM startup and API crash recovery[\s\S]*?test-startup-recovery\.ps1/,
  );
  assert.match(
    windows,
    /github\.event_name == 'workflow_dispatch' \|\| github\.ref == 'refs\/heads\/main'/,
  );
  assert.doesNotMatch(
    workflow.slice(0, workflow.indexOf("  windows:")),
    /windows-host-smoke|test-installer\.ps1/,
  );

  const installerTest = readFileSync(
    new URL("../../scripts/legacy/test-installer.ps1", import.meta.url),
    "utf8",
  );
  assert.match(installerTest, /-TestMode/);
  assert.match(installerTest, /Invoke-Setup \$sourcePath "build"/);
  assert.match(installerTest, /source-sha\.pending\.txt/);
  assert.match(
    installerTest,
    /substituted LuciaLegacyApp and LuciaLegacyHostUpdate scheduled tasks/,
  );
  assert.match(installerTest, /substituted firewall rules/);
  assert.match(
    installerTest,
    /finally\s*\{[\s\S]*?Remove-Item -LiteralPath \$testRoot/,
  );
  for (const scriptName of [
    "bootstrap-source.ps1",
    "commit-source-revision.ps1",
    "setup.ps1",
  ]) {
    const script = readFileSync(
      new URL(`../../scripts/legacy/${scriptName}`, import.meta.url),
      "utf8",
    );
    assert.match(script, /TestMode/);
    assert.match(script, /assert-test-install-root\.ps1/);
  }
  assert.match(
    readFileSync(
      new URL(
        "../../scripts/legacy/assert-test-install-root.ps1",
        import.meta.url,
      ),
      "utf8",
    ),
    /ReparsePoint/,
  );
  assert.match(
    readFileSync(
      new URL(
        "../../scripts/legacy/assert-test-install-root.ps1",
        import.meta.url,
      ),
      "utf8",
    ),
    /protectedRoot/,
  );
  const installerCmd = readFileSync(
    new URL("../../Get-Legacy.cmd", import.meta.url),
    "utf8",
  );
  assert.match(
    installerCmd,
    /if \(\$env:CI -eq '1' -and \$env:LEGACY_INSTALLER_REF\)[\s\S]*?\$commit=\$env:LEGACY_INSTALLER_REF\.ToLowerInvariant\(\)/,
  );
  assert.match(
    installerCmd,
    /raw\.githubusercontent\.com\/'\+\$repo\+'\/'\+\$commit\+'\/scripts\/legacy\/bootstrap-source\.ps1/,
  );
  assert.match(installerCmd, /& \$env:BOOTSTRAP .* -Repository \$repo -Revision \$commit/);
  assert.match(
    installerCmd,
    /if %EC%==0 powershell[\s\S]*commit-source-revision\.ps1/,
  );
  const bootstrapSource = readFileSync(
    new URL("../../scripts/legacy/bootstrap-source.ps1", import.meta.url),
    "utf8",
  );
  assert.match(bootstrapSource, /\[string\]\$Repository = "ravenslight2010\/lucias-legacy-app"/);
  assert.match(bootstrapSource, /\[string\]\$Revision/);
  assert.match(bootstrapSource, /\$CommitSha = \$Revision/);
  assert.match(bootstrapSource, /\$repoName \+ "-" \+ \$CommitSha/);
  assert.match(
    bootstrapSource,
    /codeload\.github\.com\/\$repo\/zip\/\$CommitSha/,
  );
  assert.match(
    bootstrapSource,
    /source-sha\.pending\.txt/,
  );

  const smoke = readFileSync(
    new URL("../../scripts/src/windows-host-smoke.mjs", import.meta.url),
    "utf8",
  );
  assert.match(smoke, /127\.0\.0\.1/);
  assert.match(smoke, /\/api\/livez/);
  assert.match(smoke, /\/api\/readyz/);
  assert.match(
    smoke,
    /finally\s*\{[\s\S]*?stopChild\(web\)[\s\S]*?stopChild\(api\)/,
  );
  assert.match(
    smoke,
    /DATABASE_URL: "postgresql:\/\/invalid:invalid@127\.0\.0\.1:1/,
  );
  assert.match(
    smoke,
    /Database-backed 200 is checked in Linux integration tests and the Windows SYSTEM startup simulation/,
  );

  const startupSimulation = readFileSync(
    new URL("../../scripts/legacy/test-startup-recovery.ps1", import.meta.url),
    "utf8",
  );
  assert.match(startupSimulation, /RUNNER_ENVIRONMENT -ne "github-hosted"/);
  assert.match(startupSimulation, /Register-LegacyAppStartupTask/);
  assert.match(startupSimulation, /Wait-ForAppReady 90/);
  assert.match(
    startupSimulation,
    /Wait-ForApiCrashRecovery \$apiProcessId \$webProcessId \$apiCrashRecoveryTimeoutSeconds/,
  );
  assert.match(startupSimulation, /Stop-Process -Id \$apiProcessId -Force/);
  assert.match(
    startupSimulation,
    /Windows unexpected API crash recovery passed\./,
  );
  assert.match(startupSimulation, /databaseReady -and \$taskRunning/);
  assert.match(startupSimulation, /simulated restart stop/);
  // PowerShell 5.1 returns one listener as a bare object without a usable Count.
  assert.doesNotMatch(startupSimulation, /(?<!@)\(Get-ListeningConnections [^)]*\)\.Count/);
  // A redirected pg_ctl keeps PowerShell waiting on the server's inherited pipe.
  assert.match(startupSimulation, /Start-Process -FilePath \(Join-Path \$postgresBin "pg_ctl\.exe"\)/);
  assert.doesNotMatch(startupSimulation, /&[^\n]*pg_?ctl[^\n]*>/i);
  assert.match(
    startupSimulation,
    /finally\s*\{[\s\S]*?Unregister-ScheduledTask[\s\S]*?Remove-Item -LiteralPath \$databaseData/,
  );
  assert.match(
    readFileSync(
      new URL(
        "../../scripts/legacy/register-legacy-startup-task.ps1",
        import.meta.url,
      ),
      "utf8",
    ),
    /New-ScheduledTaskTrigger -AtStartup[\s\S]*?New-ScheduledTaskPrincipal -UserId "SYSTEM"/,
  );
  assert.match(
    readFileSync(
      new URL("../../scripts/legacy/setup.ps1", import.meta.url),
      "utf8",
    ),
    /Register-LegacyAppStartupTask -InstallRoot \$InstallRoot/,
  );
  const startupScript = readFileSync(
    new URL("../../scripts/legacy/start-legacy.ps1", import.meta.url),
    "utf8",
  );
  assert.match(
    startupScript,
    /param\(\[string\]\$InstallRoot = "C:\\runcalc\\legacy"\)/,
  );
  assert.match(startupScript, /LEGACY_NODE_EXE/);

  const uninstall = readFileSync(
    new URL("../../scripts/legacy/uninstall.ps1", import.meta.url),
    "utf8",
  );
  assert.match(
    uninstall,
    /Unregister-ScheduledTask -TaskName "LuciaLegacyHostUpdate"/,
  );
  const checklist = readFileSync(
    new URL("../../docs/windows-self-hosting.md", import.meta.url),
    "utf8",
  );
  for (const acceptance of [
    "Isolated elevated-host acceptance",
    "Restart the machine",
    "`source-sha.txt` advances",
    "previous `app` payload is restored",
    "Uninstall-Legacy.cmd",
    "startup-recovery simulation",
    "not a machine reboot",
    "daily updater",
    "task as `SYSTEM`",
    "temporary runner-only wrapper",
    "normal scheduled updates",
    "still read `main`",
  ]) {
    assert.ok(
      checklist.includes(acceptance),
      `Missing Windows host acceptance step: ${acceptance}`,
    );
  }
});

test("real Windows installer acceptance is manual, elevated, and verifies cleanup", () => {
  const workflow = read("ci.yml");
  const acceptanceJob = workflow.slice(
    workflow.indexOf("  windows-installer-acceptance:"),
  );
  assert.match(
    workflow,
    /workflow_dispatch:[\s\S]*?run_windows_installer_acceptance:/,
  );
  assert.match(
    acceptanceJob,
    /github\.event_name == 'workflow_dispatch' && inputs\.run_windows_installer_acceptance == true/,
  );
  assert.match(acceptanceJob, /runs-on: windows-latest/);
  assert.match(acceptanceJob, /test-real-installer\.ps1/);

  const acceptance = readFileSync(
    new URL("../../scripts/legacy/test-real-installer.ps1", import.meta.url),
    "utf8",
  );
  assert.match(acceptance, /GITHUB_ACTIONS/);
  assert.match(acceptance, /WindowsBuiltInRole\]::Administrator/);
  assert.match(acceptance, /running the simulated daily SYSTEM updater through Get-Legacy\.cmd/);
  assert.match(acceptance, /Start-ScheduledTask -TaskName "LuciaLegacyHostUpdate"/);
  assert.match(acceptance, /-AcceptanceRevision "\$updateRevision"/);
  assert.match(acceptance, /scheduled host updater is not configured to run as SYSTEM/);
  assert.match(acceptance, /scheduled host updater does not launch the installed update-host\.ps1/);
  assert.doesNotMatch(acceptance, /Join-Path \$sourcePath "scripts\\legacy\\setup\.ps1"\)[\s\S]*?updateLog/);
  assert.match(acceptance, /Assert-InstalledAppResources/);
  assert.match(acceptance, /Assert-NoInstalledAppResources/);
  assert.match(acceptance, /Assert-ConfigHashesUnchanged \$baselineConfig/);
  assert.match(
    acceptance,
    /Assert-Revision \$installedRevisionPath \$updateRevision/,
  );
  assert.match(
    acceptance,
    /WITH seeded AS \(INSERT INTO factory_kv[\s\S]*?RETURNING value->>'marker' AS marker\) SELECT marker FROM seeded/,
  );
  assert.match(
    acceptance,
    /\$stage = "checking application readiness and installed resources"[\s\S]*?Wait-ForApplicationProbes[\s\S]*?SELECT value->>'marker' FROM factory_kv[\s\S]*?did not survive the successful update/,
  );
  assert.match(acceptance, /Assert-ApplicationCanReadMarker/);
  assert.match(acceptance, /WITH removed AS \(DELETE FROM factory_kv[\s\S]*?RETURNING key\) SELECT key FROM removed/);
  assert.match(acceptance, /if \(\[string\]::IsNullOrWhiteSpace\(\$Password\)\)/);
  assert.match(acceptance, /The installation database password file is empty/);
  assert.match(
    acceptance,
    /reinstalling against the retained database and reading the saved record[\s\S]*?auth\/sign-in[\s\S]*?Assert-ApplicationCanReadMarker/,
  );
  assert.match(acceptance, /api\/factory-data\/operational/);
  assert.match(acceptance, /DELETE FROM users WHERE id = '\$acceptanceUserId'/);
  assert.match(acceptance, /DELETE FROM factory_kv[\s\S]*?RETURNING key/);
  assert.match(acceptance, /controlled-schema-push-unreachable-database/);
  assert.match(acceptance, /ECONNREFUSED\|connect/);
  assert.match(acceptance, /AcceptanceTestFailRollbackRestore/);
  assert.match(acceptance, /AcceptanceTestFailAppRemoval/);
  assert.match(acceptance, /ROLLBACK FAILED:/);
  assert.match(acceptance, /Previous application backup preserved at/);
  assert.match(
    acceptance,
    /Assert-DirectorySnapshotUnchanged \$recoverableBackups\[0\]\.FullName \$rollbackAppSnapshot/,
  );
  assert.match(
    acceptance,
    /Move-Item -LiteralPath \$recoverableBackups\[0\]\.FullName -Destination \$previousApp/,
  );
  assert.match(acceptance, /app-removal-failure-update\.log/);
  assert.match(
    acceptance,
    /Update failed: Build failed\\\. ROLLBACK FAILED:/,
  );
  assert.match(
    acceptance,
    /ROLLBACK FAILED: Access to the failed app folder was denied[\s\S]*?Previous application backup preserved at/,
  );
  assert.match(
    acceptance,
    /Assert-DirectorySnapshotUnchanged \$appRemovalBackups\[0\]\.FullName \$appRemovalSnapshot[\s\S]*?Move-Item -LiteralPath \$appRemovalBackups\[0\]\.FullName -Destination \$previousApp/,
  );
  assert.match(
    acceptance,
    /Controlled failed-app removal passed[\s\S]*?running the injected schema-push failure and verifying rollback/,
  );
  assert.match(
    acceptance,
    /Assert-DirectorySnapshotUnchanged \$previousApp \$appSnapshot/,
  );
  assert.match(acceptance, /Assert-NoAppBackupArtifacts/);
  assert.match(acceptance, /\$psql -X -q -w/);
  assert.match(
    acceptance,
    /A successful update keeps the replaced app folder[\s\S]*?Remove-Item -Recurse -Force -ErrorAction Stop\s+Assert-NoAppBackupArtifacts/,
  );
  assert.match(
    acceptance,
    /if \(\$cleanupFailure\) \{[\s\S]*?if \(\$failure\) \{[\s\S]*?acceptance failed: \$failure; disposable-runner cleanup also failed: \$cleanupFailure/,
  );
  assert.match(acceptance, /Start-ScheduledTask -TaskName "LuciaLegacyApp"/);
  assert.match(acceptance, /schema-failure-update\.log/);
  assert.match(acceptance, /removing the reinstalled application resources/);
  assert.match(acceptance, /LuciaLegacyHostUpdate/);
  assert.match(acceptance, /Lucia Legacy App 5173/);
  assert.match(acceptance, /function Stop-InstalledAppProcesses[\s\S]*?CommandLine\.Contains\(\$installRoot\)/);
  assert.match(acceptance, /windows-acceptance-previous-app\.txt/);
  assert.match(acceptance, /Shared Node\.js, pnpm, PostgreSQL, and Ollama/);
  assert.match(readFileSync(new URL("../../scripts/legacy/update-host.ps1", import.meta.url), "utf8"),
    /config\\source-sha\.txt[\s\S]*?AcceptanceRevision[\s\S]*?RUNNER_OS[\s\S]*?LUCIA_LEGACY_UPDATE_MODE[\s\S]*?host-update-output\.log[\s\S]*?\$commandLine = "\/d \/s? \/c[\s\S]*?Start-Process -FilePath \$env:ComSpec/);
  const launcher = readFileSync(new URL("../../Get-Legacy.cmd", import.meta.url), "utf8");
  assert.match(launcher, /LUCIA_LEGACY_NONINTERACTIVE/);
  assert.match(launcher, /LUCIA_LEGACY_ACCEPTANCE_SHA[\s\S]*?raw\.githubusercontent\.com/);
  assert.match(launcher, /LUCIA_LEGACY_UPDATE_MODE[\s\S]*?-UpdateMode/);
  assert.match(launcher, /function DownloadBootstrap[\s\S]*?\$attempt -le 5[\s\S]*?TimeoutSec 30[\s\S]*?Start-Sleep[\s\S]*?DownloadBootstrap \$uri/);
  assert.match(readFileSync(new URL("../../scripts/legacy/bootstrap-source.ps1", import.meta.url), "utf8"),
    /LUCIA_LEGACY_ACCEPTANCE_SHA[\s\S]*?GITHUB_ACTIONS[\s\S]*?RUNNER_OS[\s\S]*?function Invoke-GitHubDownload[\s\S]*?\$attempt -le 5[\s\S]*?TimeoutSec 30[\s\S]*?Invoke-GitHubDownload -Uri/);

  const setup = readFileSync(
    new URL("../../scripts/legacy/setup.ps1", import.meta.url),
    "utf8",
  );
  assert.match(
    setup,
    /if \(\$AcceptanceTestFailRollbackRestore\)[\s\S]*?restricted to elevated GitHub Actions acceptance/,
  );
  assert.match(
    setup,
    /if \(\$AcceptanceTestFailAppRemoval\)[\s\S]*?restricted to elevated GitHub Actions acceptance/,
  );
  assert.match(
    setup,
    /Acceptance test forced failed app folder removal failure[\s\S]*?Remove-Item -LiteralPath \$appDest -Recurse -Force -ErrorAction Stop/,
  );
  assert.match(setup, /ROLLBACK FAILED: \$rollbackFailure/);
  assert.match(setup, /Previous application backup preserved at \$backupPath/);
  assert.match(setup, /function Verify-UpdatePrerequisites[\s\S]*?Installed Node\.js[\s\S]*?Installed pnpm[\s\S]*?Installed PostgreSQL[\s\S]*?SELECT 1/);
  assert.match(setup, /if \(\$UpdateMode\) \{[\s\S]*?Verify-UpdatePrerequisites[\s\S]*?Install-App[\s\S]*?Register-StartupTask[\s\S]*?\} else \{[\s\S]*?Ensure-Ollama[\s\S]*?Write-AiEnv/);
  assert.match(setup, /if \(\$UpdateMode\) \{\s*\$appProcessIds = @\(Get-NetTCPConnection -LocalPort \$ApiPort, \$WebPort/);
  assert.match(setup, /\$exists = \[string\]\(& psql[\s\S]*?SELECT EXISTS/);
  assert.match(
    setup,
    /if \(\$LASTEXITCODE -ne 0\) \{ Fail "Could not check whether database legacy exists" \}/,
  );
});

test("the release Home-opening lane runs the guarded phone-only measurement", () => {
  const workflow = read("playwright.yml");
  const packageJson = JSON.parse(
    readFileSync(
      new URL("../../artifacts/run-calculator/package.json", import.meta.url),
      "utf8",
    ),
  );
  const config = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.home-opening-measurement.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  const command = packageJson.scripts["test:e2e:home-opening-measurement"];

  assert.equal(
    BROWSER_CI_LANES.find((lane) => lane.lane === "home-opening")?.config,
    "home-opening-measurement",
  );
  assert.match(workflow, /POSTGRES_DB: run_calc_e2e/);
  assert.match(workflow, /playwright\.home-opening-measurement\.config\.ts/);
  assert.match(workflow, /--trace=off/);
  assert.match(command, /--project=phone-chromium/);
  assert.match(
    command,
    /measures five cold authenticated Home openings and deferred-panel first use/,
  );
  assert.match(command, /--reporter=list,html --trace=retain-on-failure/);
  assert.match(
    config,
    /Home opening measurement requires the isolated runner's disposable local database/,
  );
  assert.match(
    config,
    /testMatch: \["home-opening-measurement\.spec\.ts", "home-deferred-panels\.spec\.ts"\]/,
  );
});

test("physical-device credentials are gated behind manual execution", () => {
  const source = read("mobile-platforms.yml");
  const physical = source.slice(source.indexOf("  physical-devices:"));
  assert.match(physical, /if: github\.event_name == 'workflow_dispatch'/);
  assert.match(physical, /secrets\.PLAYWRIGHT_REAL_MOBILE_WS_ENDPOINT/);
  assert.match(physical, /secrets\.PLAYWRIGHT_REAL_IOS_SAFARI_WS_ENDPOINT/);
  assert.match(physical, /NOT RUN/);
  assert.match(source, /Summarize skipped WebKit PWA tests/);
  const pwaConfig = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.pwa.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.match(pwaConfig, /pwa-results\.json/);
  assert.match(pwaConfig, /playwright-report\/pwa/);
});

test("CI reporting does not invoke the incomplete legacy evidence infrastructure", () => {
  const source = readFileSync(
    new URL(
      "../../artifacts/run-calculator/playwright.ci.config.ts",
      import.meta.url,
    ),
    "utf8",
  );
  assert.doesNotMatch(source, /release-duration-reporter/);
  assert.match(source, /reporter:/);
  assert.match(read("security.yml"), /check-tracked-secrets\.mjs/);
});

test("the archive reduced-motion lane keeps calculator coverage without optional preview dependencies", () => {
  const harness = reducedMotionHarness({ exists: () => false });
  assert.equal(harness.hasSandbox, false);
  assert.equal(harness.webServer.length, 1);
  assert.deepEqual(
    harness.surfaces.map((surface) => surface.name),
    ["calculator"],
  );
  assert.ok(harness.webServer[0].cwd.endsWith("run-calculator"));
  assert.equal(harness.surfaces[0].url, harness.webServer[0].url);
});

test("a restored preview artifact enables both its server and its test surfaces", () => {
  const harness = reducedMotionHarness({
    exists: () => true,
    serveBuiltOutput: true,
  });
  assert.equal(harness.webServer.length, 2);
  assert.equal(harness.surfaces.length, 3);
  const previewServer = harness.webServer.find((server) =>
    server.cwd.endsWith("mockup-sandbox"),
  );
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
  assert.match(
    source,
    /node scripts\/src\/postgres-backup-offsite\.mjs check-health/,
  );
  assert.doesNotMatch(source, /upload-artifact/);
  assert.doesNotMatch(source, /--passphrase/);
});
