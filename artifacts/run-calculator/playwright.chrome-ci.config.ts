import { defineConfig, devices } from "@playwright/test";
import {
  releaseBrowserBaseUrl,
  releaseBrowserWebServers,
} from "./playwright.release-servers";

const baseURL = releaseBrowserBaseUrl(
  process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`,
);

export default defineConfig({
  webServer: releaseBrowserWebServers(),
  testDir: "./e2e",
  testMatch: [
    "cross-device-smoke.spec.ts",
    "branded-browser-runtime.spec.ts",
  ],
  timeout: 75_000,
  globalTimeout: 20 * 60_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/google-chrome",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/google-chrome", open: "never" }],
    ["json", { outputFile: "playwright-report/google-chrome-results.json" }],
  ],
  use: {
    baseURL,
    channel: "chrome",
    headless: true,
    serviceWorkers: "block",
    trace: "off",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    {
      name: "google-chrome-desktop",
      use: { ...devices["Desktop Chrome"], channel: "chrome" },
    },
    {
      name: "google-chrome-phone-viewport",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 390, height: 844 },
        channel: "chrome",
      },
    },
  ],
});
