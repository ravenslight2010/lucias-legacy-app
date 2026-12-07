import { pathToFileURL } from "node:url";

// One inventory for routine CI and bounded manual calibration. Calibration
// scopes never change the inventory of any selected full-browser shard.
export const BROWSER_CI_LANES = [
  { lane: "chromium-1", config: "ci", shard: "1/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-1", config: "webkit-ci", shard: "1/4", browsers: "webkit", browser_cache: "webkit", shard_weights: "19:3:14:14" },
  { lane: "chromium-2", config: "ci", shard: "2/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-2", config: "webkit-ci", shard: "2/4", browsers: "webkit", browser_cache: "webkit", shard_weights: "19:3:14:14" },
  { lane: "chromium-3", config: "ci", shard: "3/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-3", config: "webkit-ci", shard: "3/4", browsers: "webkit", browser_cache: "webkit", shard_weights: "19:3:14:14" },
  { lane: "chromium-4", config: "ci", shard: "4/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-4", config: "webkit-ci", shard: "4/4", browsers: "webkit", browser_cache: "webkit", shard_weights: "19:3:14:14" },
  { lane: "android-phone-emulation", config: "phone", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "accessibility", config: "a11y", browsers: "chromium", browser_cache: "chromium" },
  { lane: "sync-recovery", config: "sync-convergence", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit", config: "webkit", browsers: "webkit", browser_cache: "webkit" },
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
  { lane: "import-gold", config: "import-gold", browsers: "chromium", browser_cache: "chromium" },
  { lane: "home-opening", config: "home-opening-measurement", browsers: "chromium", browser_cache: "chromium" },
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
      "android-phone-emulation", "pwa", "sync-recovery", "reduced-motion",
      "live-authority", "authority-webkit-phone", "csp-security", "import-gold",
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(`matrix=${JSON.stringify(browserCiMatrix(process.env.BROWSER_SUITE || "all"))}`);
}
