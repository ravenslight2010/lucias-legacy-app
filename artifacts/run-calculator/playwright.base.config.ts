import type { PlaywrightTestConfig } from "@playwright/test";
import {
  releaseBrowserBaseUrl,
  releaseBrowserWebServers,
} from "./playwright.release-servers";
import {
  PLAYWRIGHT_PREFLIGHT_IGNORED_SPEC_FILES,
  validateBrowserSpecSyntaxDirectory,
} from "./e2e/validate-browser-spec-syntax";
import { FULL_BROWSER_EXCLUDED_CASE_PATTERN } from "../../scripts/src/full-browser-case-contract.mjs";

const baseURL = releaseBrowserBaseUrl(
  process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`,
);

// Validate the complete suite before global setup touches disposable test data.
validateBrowserSpecSyntaxDirectory(
  new URL("./e2e/", import.meta.url),
  PLAYWRIGHT_PREFLIGHT_IGNORED_SPEC_FILES,
);

export const playwrightBaseConfig: PlaywrightTestConfig = {
  webServer: releaseBrowserWebServers(),
  testDir: "./e2e",
  // Node/Vitest helper tests in this directory are not browser specifications.
  testMatch: "**/*.spec.ts",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 60_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL,
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    // Keep failure screenshots and traces without requiring Playwright's
    // separately-installed ffmpeg package in the release environment.
    video: "off",
  },
  // WebKit and the desktop/phone calendar matrix have isolated standard-release
  // configs. Keep them out of the destructive full suite so that suite retains
  // its existing case/runtime budget instead of duplicating focused coverage.
  testIgnore: [
    // Focused importer safety matrix has its own Chromium/WebKit config.
    "**/task3494-audited-import.spec.ts",
    // Synthetic immutable-history read/reload journey has its own debug lane.
    "**/completed-history-archive.spec.ts",
    // Authority continuity has explicit remaining-only Chromium/WebKit lanes.
    // Do not duplicate it or alter the reviewed full-suite case inventory.
    "live-authority.spec.ts",
    "live-authority-continuation.spec.ts",
    "calendar.spec.ts",
    "release-webkit-smoke.spec.ts",
    "branded-browser-runtime.spec.ts",
    // Owner-reviewed dedicated harnesses; see docs/automated-test-coverage.md.
    // These require different servers, opt-in capture, engines, or build setup.
    "csp-production.spec.ts",
    "docker-caddy-browser-smoke.spec.ts",
    "home-opening-measurement.spec.ts",
    "reduced-motion.spec.ts",
    "webkit-https.spec.ts",
    "recipe-picker-webkit.spec.ts",
    // Feature workflows use explicit disposable-server environments and
    // dedicated cross-engine lanes rather than the fixed 243-case inventory.
    "ai-outage-reviewability.spec.ts",
    "import-gold-apply.spec.ts",
    "import-gold-approvals-authenticated.spec.ts",
    "import-gold-lab-responsive.spec.ts",
    "run-insights.spec.ts",
  ],
  // Device-shaped layout and installability checks run through browser
  // emulation. Keep focused regressions outside the fixed full-browser
  // contract; their selected automated lanes are listed in the browser matrix
  // rather than relying on CLI grep flags. Three reviewed PWA sentinels remain
  // included; other handoff cases belong to playwright.pwa.config.ts.
  // The reviewed 240-case release contract includes the
  // Summary-card live-timer focus regression. Narrow-landscape sign-in checks remain
  // included. Native keyboard and background-suspension behavior is not
  // claimed by browser emulation.
  grepInvert: FULL_BROWSER_EXCLUDED_CASE_PATTERN,
};
