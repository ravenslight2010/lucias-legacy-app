import { pathToFileURL } from "node:url";

// One inventory for routine CI and bounded manual calibration. Calibration
// scopes never change the inventory of any selected full-browser shard.
export const BROWSER_CI_LANES = [
  { lane: "chromium-1", config: "ci", shard: "1/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-1", config: "webkit-ci", shard: "1/4", browsers: "webkit", browser_cache: "webkit", shard_strategy: "measured" },
  { lane: "chromium-2", config: "ci", shard: "2/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-2", config: "webkit-ci", shard: "2/4", browsers: "webkit", browser_cache: "webkit", shard_strategy: "measured" },
  { lane: "chromium-3", config: "ci", shard: "3/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-3", config: "webkit-ci", shard: "3/4", browsers: "webkit", browser_cache: "webkit", shard_strategy: "measured" },
  { lane: "chromium-4", config: "ci", shard: "4/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-4", config: "webkit-ci", shard: "4/4", browsers: "webkit", browser_cache: "webkit", shard_strategy: "measured" },
  { lane: "phone-touch-emulation", config: "phone", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "focused-schedule-save", config: "schedule-dialog-layering", browsers: "chromium webkit", browser_cache: "chromium-webkit", grep: "@focused-only" },
  { lane: "focused-multi-device", config: "multi-device", browsers: "chromium", browser_cache: "chromium", grep: "@focused-only" },
  { lane: "focused-wake-retry", config: "wake-retry", browsers: "chromium", browser_cache: "chromium", grep: "@focused-only" },
  { lane: "accessibility", config: "a11y", browsers: "chromium", browser_cache: "chromium" },
  { lane: "sync-recovery", config: "sync-convergence", browsers: "chromium", browser_cache: "chromium" },
  { lane: "firefox", config: "firefox", browsers: "firefox", browser_cache: "firefox" },
  { lane: "legacy-transfer", config: "legacy-transfer", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit", config: "webkit", browsers: "webkit", browser_cache: "webkit" },
  { lane: "compatibility", config: "compatibility", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "pwa", config: "pwa", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "calendar", config: "calendar", browsers: "chromium", browser_cache: "chromium" },
  { lane: "reduced-motion", config: "reduced-motion", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "recipe-picker", config: "recipe-picker-webkit", browsers: "webkit", browser_cache: "webkit" },
  { lane: "audited-import", config: "audited-import-focus", browsers: "chromium", browser_cache: "chromium" },
  { lane: "live-authority", config: "live-authority", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "authority-desktop", config: "live-authority-continuation", authority: "desktop-scope-end", browsers: "chromium", browser_cache: "chromium" },
  { lane: "authority-phone", config: "live-authority-continuation", authority: "chromium-phone-lifecycle-end", browsers: "chromium", browser_cache: "chromium" },
  { lane: "authority-tablet", config: "live-authority-continuation", authority: "chromium-tablet-portrait-end", browsers: "chromium", browser_cache: "chromium" },
  { lane: "authority-landscape", config: "live-authority-continuation", authority: "chromium-tablet-landscape-recovery-end", browsers: "chromium", browser_cache: "chromium" },
  { lane: "authority-webkit-desktop", config: "live-authority-continuation", authority: "webkit-desktop-recovery-lifecycle-end", browsers: "webkit", browser_cache: "webkit" },
  { lane: "authority-webkit-phone", config: "live-authority-continuation", authority: "webkit-phone-lifecycle-end", browsers: "webkit", browser_cache: "webkit" },
  { lane: "authority-webkit-tablet", config: "live-authority-continuation", authority: "webkit-tablet-portrait-full-remaining", browsers: "webkit", browser_cache: "webkit" },
  { lane: "authority-webkit-landscape", config: "live-authority-continuation", authority: "webkit-tablet-landscape-full-remaining", browsers: "webkit", browser_cache: "webkit" },
  { lane: "csp-security", config: "csp-production", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "home-opening", config: "home-opening-measurement", browsers: "chromium", browser_cache: "chromium", projects: ["desktop-chromium", "phone-chromium"] },
  { lane: "focused-startup-reload", config: "run-startup", browsers: "webkit", browser_cache: "webkit", projects: ["desktop-webkit"], grep: "reload preserves a started Run while its Sauce chunk is held in desktop WebKit" },
  { lane: "smoke", config: "smoke", browsers: "chromium", browser_cache: "chromium" },
  { lane: "field-checks", config: "field-checks", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "import-gold-apply", config: "import-gold", browsers: "chromium", browser_cache: "chromium" },
  { lane: "import-gold-ordinary", config: "import-gold-ordinary", browsers: "chromium", browser_cache: "chromium" },
  { lane: "import-gold-approvals", config: "import-gold-approvals", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "import-gold-lab", config: "import-gold-lab", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "feature-review", config: "feature-review", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "google-chrome", config: "chrome-ci", browsers: "chrome", browser_cache: "chrome" },
];

export function browserCiMatrix(scope = "all") {
  if (scope === "webkit-calibration") {
    // Explicit bootstrap for a new browser version or changed contract. Routine
    // measured lanes must never silently substitute an uncalibrated partition.
    return { include: BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci")
      .map((lane) => ({ ...lane, shard_strategy: "builtin" })) };
  }
  if (scope === "pwa-diagnostic") {
    const source = BROWSER_CI_LANES.find((lane) => lane.config === "pwa");
    return { include: [{
      ...source,
      lane: "pwa-worker-lifecycle-diagnostic",
      grep: "confirmed manual two-build handoff",
      projects: ["chromium", "phone-chromium", "tablet-portrait-chromium"],
      worker_diagnostics: true,
    }] };
  }
  if (scope === "manager-diagnostic") {
    return { include: ["ci", "webkit-ci"].map((config) => {
      const source = BROWSER_CI_LANES.find((lane) => lane.config === config);
      return {
        lane: `${config === "ci" ? "chromium" : "webkit"}-manager-reload-proof`,
        config, browsers: source.browsers, browser_cache: source.browser_cache,
        diagnostic_spec: "e2e/manager-action-queue-stale.spec.ts",
      };
    }) };
  }
  if (scope === "full-browser-diagnostics") {
    const webkitSource = BROWSER_CI_LANES.find((lane) => lane.config === "webkit-ci");
    const chromiumSource = BROWSER_CI_LANES.find((lane) => lane.config === "ci");
    return { include: [
      {
        lane: "webkit-full-inventory-failure-diagnostics",
        config: "webkit-ci",
        browsers: webkitSource.browsers,
        browser_cache: webkitSource.browser_cache,
        diagnostic_specs: [
          "e2e/department-workflow-navigation.spec.ts",
          "e2e/accessibility-smoke.spec.ts",
          "e2e/manager-action-queue-stale.spec.ts",
          "e2e/visual-regression.spec.ts",
          "e2e/phone-layout.spec.ts",
          "e2e/qc-brix-authenticated.spec.ts",
          "e2e/dough-correction-resume.spec.ts",
          "e2e/home-deferred-panels.spec.ts",
          "e2e/live-sauce-dough-phone.spec.ts",
          "e2e/qc-allergen-activity-responsive.spec.ts",
          "e2e/qc-date-code-authenticated.spec.ts",
          "e2e/qc-import-review-authenticated.spec.ts",
          "e2e/qc-import-review-reload-badge.spec.ts",
          "e2e/recipe-refresh-start-freeze.spec.ts",
          "e2e/spec-import-unit-provenance.spec.ts",
          "e2e/run-startup-slow-network.spec.ts",
          "e2e/screen-off-wake.spec.ts",
          "e2e/sync-convergence.spec.ts",
          "e2e/warehouse-coverage.spec.ts",
        ],
        grep: "production, warehouse, QC, and management remain connected"
          + "|schedule calendar is labeled, keyboard operable, and free of obvious violations"
          + "|loads the active view without hiding large queue history"
          + "|opens a scoped sync queue item in the sync diagnostics workflow"
          + "|Floor Mode remains opaque and closable at 375x812"
          + "|Floor Mode remains opaque and closable at 1280x800"
          + "|phone compact presentation and stop dialog"
          + "|manager Dough corrections resume without a catch-up write"
          + "|manager removes saved copies repeatedly without touching pending or active data"
          + "|Home opens each deferred panel in the selected browser and viewport"
          + "|Frontline App1 batch supply survives off-tab work, adjustment, pause, and reload"
          + "|renders the daily allergen report from recorded current-day sources"
          + "|QC records advisory date codes, approves exact text and retains a mismatch after reload"
          + "|authenticated managers review committed imports with stale conflict, retry, badge refresh, and persistence"
          + "|retained import QC reload and badge deltas"
          + "|cheese recipe edits refresh pending runs across browsers but freeze after Start"
          + "|dough recipe refresh stays with its original run after a rapid switch"
          + "|sauce recipe refresh stays with its original run after a rapid switch"
          + "|remembered plain ingredient batch weights survive a fresh sign-in"
          + "|failed sync keeps the retained-change retry action visible on phone"
          + "|QC manager and operator record, correct, and sign off Brix evidence"
          + "|server's first daily baseline replaces stale local day state before recovery push"
          + "|server's first daily baseline is adopted after a stream interruption"
          + "|stale-base recovery keeps the server conflict, reapplies independent edits and settles after reload"
          + "|shows amount advisories and recipe unit provenance without rescaling or blocking Apply"
          + "|Run controls work before delayed optional station panels finish loading"
          + "|D. pause, background sleep, and resume keep all live countdowns aligned"
          + "|speed adjustment during a dough run stays aligned across screen wake"
          + "|keeps the future source available with retry guidance when the destination write fails"
          + "|wake enforces reset epoch and client-date scope while unchanged writes stay no-op"
          + "|two live sessions converge through visible retry after an offline wake"
          + "|frontline supply recovers across runs and converges with a second tab"
          + "|desktop production states: live run, Mix Plan, import review, and alert dialog"
          + "|reload after a lost move acknowledgement confirms one canonical copy without replay"
          + "|manager can append when the server reports a started-today swap is unavailable"
          + "|shows capped offsite transfer guidance and hides it when onsite stock covers demand"
          + "|keeps capped offsite transfer guidance readable on a phone"
          + "|keeps capped offsite transfer guidance readable on a tablet"
          + "|shows the Warehouse switchover handoff through real tab navigation",
      },
      {
        lane: "chromium-baseline-failure-diagnostics",
        config: "ci",
        browsers: chromiumSource.browsers,
        browser_cache: chromiumSource.browser_cache,
        diagnostic_specs: [
          "e2e/accessibility-smoke.spec.ts",
          "e2e/home-deferred-panels.spec.ts",
          "e2e/live-sauce-dough-phone.spec.ts",
          "e2e/manager-action-queue-stale.spec.ts",
          "e2e/phone-layout.spec.ts",
          "e2e/recipe-refresh-start-freeze.spec.ts",
          "e2e/qc-brix-authenticated.spec.ts",
          "e2e/spec-import-unit-provenance.spec.ts",
          "e2e/sync-convergence.spec.ts",
          "e2e/screen-off-wake.spec.ts",
          "e2e/visual-regression.spec.ts",
        ],
        grep: "manager weight edits acknowledge, propagate, clear, and remain retryable across devices"
          + "|schedule calendar is labeled, keyboard operable, and free of obvious violations"
          + "|failed sync keeps the retained-change retry action visible on phone"
          + "|QC manager and operator record, correct, and sign off Brix evidence"
          + "|server's first daily baseline replaces stale local day state before recovery push"
          + "|server's first daily baseline is adopted after a stream interruption"
          + "|stale-base recovery keeps the server conflict, reapplies independent edits and settles after reload"
          + "|remembered plain ingredient batch weights survive a fresh sign-in"
          + "|loads the active view without hiding large queue history"
          + "|opens a scoped sync queue item in the sync diagnostics workflow"
          + "|shows amount advisories and recipe unit provenance without rescaling or blocking Apply"
          + "|Home opens each deferred panel in the selected browser and viewport"
          + "|Floor Mode remains opaque and closable at 1280x800"
          + "|phone compact presentation and stop dialog"
          + "|D. pause, background sleep, and resume keep all live countdowns aligned"
          + "|speed adjustment during a dough run stays aligned across screen wake"
          + "|wake enforces reset epoch and client-date scope while unchanged writes stay no-op"
          + "|two live sessions converge through visible retry after an offline wake"
          + "|frontline supply recovers across runs and converges with a second tab"
          + "|desktop production states: live run, Mix Plan, import review, and alert dialog",
      },
    ] };
  }
  if (scope === "webkit-dialog-speed-diagnostic") {
    const webkit = BROWSER_CI_LANES.find((lane) => lane.config === "webkit-ci");
    return { include: [
      {
        lane: "webkit-dialog-speed-regression-diagnostic",
        config: webkit.config,
        browsers: webkit.browsers,
        browser_cache: webkit.browser_cache,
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
    ] };
  }
  if (scope === "sync-diagnostic") {
    const source = BROWSER_CI_LANES.find((lane) => lane.config === "sync-convergence");
    return { include: [{
      ...source,
      lane: "sync-recovery-phone-write-diagnostic",
      diagnostic_spec: "e2e/sync-convergence.spec.ts",
      grep: "measures canonical edit and foreground recovery latency",
      projects: ["phone-chromium", "tablet-landscape-chromium"],
    }] };
  }
  if (scope === "visual-baselines") {
    return { include: ["ci", "webkit-ci"].map((config) => {
      const source = BROWSER_CI_LANES.find((lane) => lane.config === config);
      return {
        lane: `${config === "ci" ? "chromium" : "webkit"}-baseline-candidates`,
        config, browsers: source.browsers, browser_cache: source.browser_cache,
        baseline_capture: true,
      };
    }) };
  }
  if (scope === "baseline-repairs") {
    const lanes = new Set([
      "phone-touch-emulation", "pwa", "sync-recovery", "reduced-motion",
      "live-authority", "authority-webkit-phone", "csp-security",
    ]);
    const diagnostics = ["ci", "webkit-ci"].map((config) => {
      const source = BROWSER_CI_LANES.find((lane) => lane.config === config);
      return {
        lane: `${config === "ci" ? "chromium" : "webkit"}-manager-reload-proof`,
        config, browsers: source.browsers, browser_cache: source.browser_cache,
        diagnostic_spec: "e2e/manager-action-queue-stale.spec.ts",
      };
    });
    return { include: [...diagnostics, ...BROWSER_CI_LANES.filter((lane) => lanes.has(lane.lane))] };
  }
  if (!["all", "full-browsers", "webkit"].includes(scope)) {
    throw new Error(`Unknown browser CI scope: ${scope}`);
  }
  const include = BROWSER_CI_LANES.filter((lane) =>
    scope === "all" || lane.config === "webkit-ci" ||
      (scope === "full-browsers" && lane.config === "ci"));
  return { include };
}

export function browserCiWindowsMatrix(scope = "all") {
  return {
    include: browserCiMatrix(scope).include.filter(
      (lane) => lane.config !== "chrome-ci" &&
        lane.config !== "csp-production" &&
        !lane.config.startsWith("import-gold") &&
        lane.config !== "feature-review",
    ),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selected = browserCiMatrix(process.env.BROWSER_SUITE || "all");
  console.log(`matrix=${JSON.stringify(selected)}`);
  console.log(`windows_matrix=${JSON.stringify(browserCiWindowsMatrix(process.env.BROWSER_SUITE || "all"))}`);
}
