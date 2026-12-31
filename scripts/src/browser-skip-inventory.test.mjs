import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { BROWSER_CI_LANES } from "./browser-ci-matrix.mjs";

const calculatorRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../artifacts/run-calculator",
);

function walk(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  });
}

test("every browser CI lane points to an existing Playwright config", () => {
  for (const lane of BROWSER_CI_LANES) {
    const config = path.join(
      calculatorRoot,
      `playwright.${lane.config}.config.ts`,
    );
    assert.ok(existsSync(config), `${lane.lane}: missing ${path.basename(config)}`);
  }
});

test("the focused multi-device lane starts local servers with a disposable database", () => {
  const config = readFileSync(
    path.join(calculatorRoot, "playwright.multi-device.config.ts"),
    "utf8",
  );
  assert.match(config, /requireDedicatedTestDatabase\(/);
  assert.match(config, /webServer:\s*releaseBrowserWebServers\(\)/);
  assert.match(config, /releaseBrowserBaseUrl\(/);
});

test("all browser and importer skip gates remain explicitly inventoried", () => {
  const roots = ["e2e", "src"].map((name) => path.join(calculatorRoot, name));
  const actual = {};
  const skipCall = /\b(?:test|it|describe)\.(?:skip|skipIf|fixme)\s*\(/g;
  for (const root of roots) {
    for (const file of walk(root).filter((file) => /\.(?:spec|test)\.tsx?$/.test(file))) {
      const relative = path.relative(calculatorRoot, file).split(path.sep).join("/");
      const count = (readFileSync(file, "utf8").match(skipCall) ?? []).length;
      if (count) actual[relative] = count;
    }
  }

  assert.deepEqual(actual, {
    "e2e/home-opening-measurement.spec.ts": 1,
    "e2e/import-gold-apply.spec.ts": 3,
    "e2e/run-live-status-recovery.spec.ts": 2,
    "e2e/run-startup-slow-network.spec.ts": 1,
    "e2e/task3494-audited-import.spec.ts": 1,
    "src/brandRenameReimportRealWorkbooks.test.ts": 2,
    "src/mergeReimportRealWorkbooks.test.ts": 2,
    "src/specImportBlendTypeAliasSkip.test.ts": 1,
    "src/specImportCheeseDuplication.test.ts": 2,
    "src/specReimportRenameMemory.test.ts": 1,
    "src/workbookPreparationAudit.test.ts": 1,
  });
});

test("focused regressions have explicit automated lane assignments", () => {
  const expected = new Map([
    ["focused-schedule-save", ["schedule-dialog-layering", "@focused-only"]],
    ["focused-multi-device", ["multi-device", "@focused-only"]],
    ["focused-wake-retry", ["wake-retry", "@focused-only"]],
    ["phone-touch-emulation", ["phone", undefined]],
    ["focused-startup-reload", ["run-startup", "reload preserves a started Run"]],
  ]);
  const focusedFileAssignments = {
    "e2e/multi-device-convergence.spec.ts": "focused-multi-device",
    "e2e/phone-layout.spec.ts": "phone-touch-emulation",
    "e2e/schedule-dialog-layering.spec.ts": "focused-schedule-save",
    "e2e/screen-off-wake.spec.ts": "focused-wake-retry",
  };
  const discoveredFocusedFiles = [];
  for (const root of ["e2e", "src"].map((name) => path.join(calculatorRoot, name))) {
    for (const file of walk(root).filter((candidate) => /\.(?:spec|test)\.tsx?$/.test(candidate))) {
      if (!readFileSync(file, "utf8").includes("@focused-only")) continue;
      discoveredFocusedFiles.push(
        path.relative(calculatorRoot, file).split(path.sep).join("/"),
      );
    }
  }
  assert.deepEqual(
    discoveredFocusedFiles.sort(),
    Object.keys(focusedFileAssignments).sort(),
    "every focused-only test file must have an explicit lane assignment",
  );

  for (const [name, [config, grep]] of expected) {
    const lane = BROWSER_CI_LANES.find((candidate) => candidate.lane === name);
    assert.ok(lane, `${name}: required lane is missing`);
    assert.equal(lane.config, config, `${name}: config changed`);
    if (grep) assert.match(lane.grep ?? "", new RegExp(grep));
  }
  for (const [file, laneName] of Object.entries(focusedFileAssignments)) {
    assert.ok(
      BROWSER_CI_LANES.some((lane) => lane.lane === laneName),
      `${file}: assigned lane ${laneName} is missing`,
    );
  }

  const homeOpening = BROWSER_CI_LANES.find((lane) => lane.lane === "home-opening");
  assert.deepEqual(homeOpening?.projects, ["desktop-chromium", "phone-chromium"]);
});

test("full-suite file exclusions are assigned to another lane or documented as optional infrastructure", () => {
  const config = readFileSync(path.join(calculatorRoot, "playwright.base.config.ts"), "utf8");
  const ignoredBlock = config.match(/testIgnore:\s*\[([\s\S]*?)\],/u)?.[1];
  assert.ok(ignoredBlock, "could not find the full-suite file exclusion list");
  const ignoredFiles = [...ignoredBlock.matchAll(/"([^"]+\.spec\.ts)"/gu)]
    .map((match) => match[1]);
  assert.deepEqual(ignoredFiles, [
    "**/task3494-audited-import.spec.ts",
    "**/completed-history-archive.spec.ts",
    "live-authority.spec.ts",
    "live-authority-continuation.spec.ts",
    "calendar.spec.ts",
    "release-webkit-smoke.spec.ts",
    "branded-browser-runtime.spec.ts",
    "csp-production.spec.ts",
    "docker-caddy-browser-smoke.spec.ts",
    "home-opening-measurement.spec.ts",
    "reduced-motion.spec.ts",
    "webkit-https.spec.ts",
    "recipe-picker-webkit.spec.ts",
    "ai-outage-reviewability.spec.ts",
    "import-gold-apply.spec.ts",
    "import-gold-approvals-authenticated.spec.ts",
    "import-gold-lab-responsive.spec.ts",
    "run-insights.spec.ts",
  ]);

  const assignedLaneByFile = new Map([
    ["**/task3494-audited-import.spec.ts", "audited-import"],
    ["live-authority.spec.ts", "live-authority"],
    ["live-authority-continuation.spec.ts", "authority-desktop"],
    ["calendar.spec.ts", "calendar"],
    ["release-webkit-smoke.spec.ts", "webkit"],
    ["branded-browser-runtime.spec.ts", "google-chrome"],
    ["csp-production.spec.ts", "csp-security"],
    ["home-opening-measurement.spec.ts", "home-opening"],
    ["reduced-motion.spec.ts", "reduced-motion"],
    ["webkit-https.spec.ts", "pwa"],
    ["recipe-picker-webkit.spec.ts", "recipe-picker"],
    ["ai-outage-reviewability.spec.ts", "feature-review"],
    ["import-gold-apply.spec.ts", ["import-gold-apply", "import-gold-ordinary"]],
    ["import-gold-approvals-authenticated.spec.ts", "import-gold-approvals"],
    ["import-gold-lab-responsive.spec.ts", "import-gold-lab"],
    ["run-insights.spec.ts", "feature-review"],
  ]);
  for (const [file, laneName] of assignedLaneByFile) {
    assert.ok(ignoredFiles.includes(file), `${file}: expected exclusion is missing`);
    for (const name of Array.isArray(laneName) ? laneName : [laneName]) {
      assert.ok(
        BROWSER_CI_LANES.some((lane) => lane.lane === name),
        `${file}: assigned lane ${name} is missing`,
      );
    }
  }

  const fullCiRunsHistory = BROWSER_CI_LANES.some((lane) => lane.config === "ci") &&
    BROWSER_CI_LANES.some((lane) => lane.config === "webkit-ci");
  assert.ok(ignoredFiles.includes("**/completed-history-archive.spec.ts"));
  assert.ok(fullCiRunsHistory, "the CI-only archive journey requires both full engines");
  assert.match(config, /docker-caddy-browser-smoke\.spec\.ts/);
  assert.match(
    readFileSync(path.resolve(calculatorRoot, "../../docs/automated-test-coverage.md"), "utf8"),
    /Docker\/Caddy packaging harness[\s\S]*Optional packaging harness/,
  );
});
