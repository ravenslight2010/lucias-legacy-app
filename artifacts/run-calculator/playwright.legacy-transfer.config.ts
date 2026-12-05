import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";
import { releaseBrowserBaseUrl, releaseBrowserWebServers } from "./playwright.release-servers";

// WebKit and Firefox run the same additions in their existing isolated lanes.
// This lane supplies Chromium without adding a second copy of the full suite.
export default defineConfig({
  testDir: "./e2e",
  testMatch: "release-webkit-smoke.spec.ts",
  grep: /earlier transfer:/,
  webServer: releaseBrowserWebServers(),
  timeout: 75_000,
  globalTimeout: 10 * 60_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/legacy-transfer",
  reporter: [["list"], ["html", { outputFolder: "playwright-report/legacy-transfer", open: "never" }]],
  use: {
    baseURL: releaseBrowserBaseUrl(process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`),
    serviceWorkers: "block", headless: true, trace: "retain-on-failure",
    screenshot: "only-on-failure", video: "off",
    launchOptions: { executablePath: resolveChromiumExecutable() },
  },
  projects: [{ name: "legacy-transfer-chromium", use: { ...devices["Desktop Chrome"] } }],
});
