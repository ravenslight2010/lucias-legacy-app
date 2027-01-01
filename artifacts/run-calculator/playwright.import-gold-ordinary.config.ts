import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";
import {
  applyImportGoldDisabledTestEnvironment,
  importGoldTestWebServers,
} from "./e2e/importGoldTestEnv";
import { releaseBrowserBaseUrl } from "./playwright.release-servers";

applyImportGoldDisabledTestEnvironment();

export default defineConfig({
  webServer: importGoldTestWebServers(),
  testDir: "./e2e",
  testMatch: "import-gold-apply.spec.ts",
  grep: /synthetic workbook imports Apply and persist without Gold capture/,
  timeout: 180_000,
  globalTimeout: 10 * 60_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/import-gold-ordinary",
  reporter: [["list"]],
  use: {
    baseURL: releaseBrowserBaseUrl(
      process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`,
    ),
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    serviceWorkers: "block",
  },
  projects: [{
    name: "desktop-chromium",
    use: {
      ...devices["Desktop Chrome"],
      viewport: { width: 1280, height: 900 },
      launchOptions: { executablePath: resolveChromiumExecutable() },
    },
  }],
});
