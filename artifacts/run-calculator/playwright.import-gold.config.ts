import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";
import {
  releaseBrowserBaseUrl,
} from "./playwright.release-servers";
import {
  applyImportGoldDisabledTestEnvironment,
  importGoldTestWebServers,
} from "./e2e/importGoldTestEnv";

// Exercise a configured but unavailable private evaluator without depending
// on a developer's machine or accidentally calling a real provider.
applyImportGoldDisabledTestEnvironment();
const isolatedScorerEnvironment = {
  IMPORT_GOLD_LOCAL_ENABLED: "true",
  IMPORT_GOLD_LOCAL_BASE_URL: "http://127.0.0.1:1/v1",
  IMPORT_GOLD_LOCAL_LIVE: "false",
};

export default defineConfig({
  webServer: importGoldTestWebServers(isolatedScorerEnvironment),
  testDir: "./e2e",
  testMatch: "import-gold-apply.spec.ts",
  grep: /development-only synthetic local scoring retains a safe unavailable result/,
  timeout: 180_000,
  globalTimeout: 10 * 60_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/import-gold-apply",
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
