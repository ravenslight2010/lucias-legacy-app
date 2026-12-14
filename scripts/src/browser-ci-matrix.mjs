import { pathToFileURL } from "node:url";

export const BROWSER_CI_LANES = [
  { lane: "webkit", config: "webkit", browsers: "webkit", browser_cache: "webkit" },
  { lane: "compatibility", config: "compatibility", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "chromium-4", config: "ci", shard: "4/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "chromium-1", config: "ci", shard: "1/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "chromium-2", config: "ci", shard: "2/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "chromium-3", config: "ci", shard: "3/4", browsers: "chromium", browser_cache: "chromium" },
  { lane: "webkit-full-1", config: "webkit-ci", shard: "1/4", browsers: "webkit", browser_cache: "webkit" },
  { lane: "webkit-full-2", config: "webkit-ci", shard: "2/4", browsers: "webkit", browser_cache: "webkit" },
  { lane: "webkit-full-3", config: "webkit-ci", shard: "3/4", browsers: "webkit", browser_cache: "webkit" },
  { lane: "webkit-full-4", config: "webkit-ci", shard: "4/4", browsers: "webkit", browser_cache: "webkit" },
  { lane: "android-phone-emulation", config: "phone", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
  { lane: "accessibility", config: "a11y", browsers: "chromium", browser_cache: "chromium" },
  { lane: "sync-recovery", config: "sync-convergence", browsers: "chromium", browser_cache: "chromium" },
  { lane: "firefox", config: "firefox", browsers: "firefox", browser_cache: "firefox" },
  { lane: "legacy-transfer", config: "legacy-transfer", browsers: "chromium", browser_cache: "chromium" },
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
  { lane: "smoke", config: "smoke", browsers: "chromium", browser_cache: "chromium" },
  { lane: "field-checks", config: "field-checks", browsers: "chromium webkit", browser_cache: "chromium-webkit" },
];

export function browserCiMatrix(scope = "all") {
  if (!["all", "full-browsers", "webkit-calibration"].includes(scope)) {
    throw new Error(`Unknown browser CI scope: ${scope}`);
  }
  const lanes = scope === "webkit-calibration"
    ? BROWSER_CI_LANES.filter((lane) => lane.config === "webkit-ci")
      .map((lane) => ({ ...lane, shard_strategy: "builtin" }))
    : scope === "full-browsers"
      ? BROWSER_CI_LANES.filter((lane) =>
        lane.lane.startsWith("chromium-") || lane.lane.startsWith("webkit-full-"))
      : BROWSER_CI_LANES;
  return { include: lanes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const scope = process.env.BROWSER_SUITE ?? "all";
  process.stdout.write(`matrix=${JSON.stringify(browserCiMatrix(scope))}\n`);
}
