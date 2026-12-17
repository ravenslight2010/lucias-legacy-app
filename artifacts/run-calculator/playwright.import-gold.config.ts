import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";
import {
  releaseBrowserBaseUrl,
  releaseBrowserWebServers,
} from "./playwright.release-servers";

// Exercise a configured but unavailable private evaluator without depending
// on a developer's machine or accidentally calling a real provider.
const localServers = releaseBrowserWebServers();
const webServers = Array.isArray(localServers) ? localServers : localServers ? [localServers] : [];
const isolatedScorerEnvironment =
  process.env.RELEASE_BROWSER_LOCAL_SERVERS === "1"
    && process.env.IMPORT_GOLD_LOCAL_LIVE !== "true"
    ? {
      IMPORT_GOLD_LOCAL_ENABLED: "true",
      IMPORT_GOLD_LOCAL_BASE_URL: "http://127.0.0.1:1/v1",
    }
    : {};

export default defineConfig({
  webServer: webServers.map((server) => ({
    ...server,
    env: { ...server.env, ...isolatedScorerEnvironment },
  })),
  testDir: "./e2e",
  testMatch: "import-gold-apply.spec.ts",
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
