import { defineConfig, devices } from "@playwright/test";
import {
  releaseBrowserBaseUrl,
  releaseBrowserWebServers,
} from "./playwright.release-servers";

// Reuse real authenticated operational contracts, not a second mock app.
// Firefox has no Chromium binary override or WebKit-specific launch flags.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "release-webkit-smoke.spec.ts",
  webServer: releaseBrowserWebServers(),
  timeout: 75_000,
  globalTimeout: 10 * 60_000,
  retries: 0,
  workers: 1,
  fullyParallel: false,
  outputDir: "test-results/firefox",
  reporter: [["list"], ["html", { outputFolder: "playwright-report/firefox", open: "never" }]],
  use: {
    baseURL: releaseBrowserBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`,
    ),
    headless: true,
    serviceWorkers: "block",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    { name: "firefox-desktop", use: { ...devices["Desktop Firefox"] } },
    {
      name: "firefox-narrow",
      use: { ...devices["Desktop Firefox"], viewport: { width: 390, height: 844 } },
    },
  ],
});
