import { defineConfig } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";
import { requireDedicatedTestDatabase } from "./e2e/isolation";
import {
  releaseBrowserBaseUrl,
  releaseBrowserWebServers,
} from "./playwright.release-servers";

const localServers = process.env.RELEASE_BROWSER_LOCAL_SERVERS === "1";
const localApiPort = process.env.RELEASE_BROWSER_API_PORT ?? "18083";
if (!process.env.PLAYWRIGHT_API_BASE_URL) {
  process.env.PLAYWRIGHT_API_BASE_URL =
    `http://127.0.0.1:${localServers ? localApiPort : process.env.RELEASE_BROWSER_API_PORT ?? "8080"}`;
} else if (localServers) {
  const configuredApi = new URL(process.env.PLAYWRIGHT_API_BASE_URL);
  if (
    configuredApi.protocol !== "http:"
    || !["127.0.0.1", "localhost"].includes(configuredApi.hostname)
    || configuredApi.port !== localApiPort
  ) {
    throw new Error(
      `RELEASE_BROWSER_LOCAL_SERVERS requires PLAYWRIGHT_API_BASE_URL to use local API port ${localApiPort}`,
    );
  }
}

const baseURL = releaseBrowserBaseUrl(
  process.env.PLAYWRIGHT_BASE_URL ??
  (process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://127.0.0.1:5173"),
);

requireDedicatedTestDatabase("Multi-device convergence Playwright setup");

/**
 * Bounded, serialized two-context convergence lane. The spec creates its own
 * desktop and phone-sized contexts; no global setup is inherited because the
 * spec owns its disposable live-day cleanup.
 */
export default defineConfig({
  webServer: releaseBrowserWebServers(),
  testDir: "./e2e",
  testMatch: "multi-device-convergence.spec.ts",
  timeout: 60_000,
  globalTimeout: 180_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/multi-device",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/multi-device", open: "never" }],
  ],
  use: {
    baseURL,
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    launchOptions: {
      executablePath: resolveChromiumExecutable(),
    },
  },
  projects: [{ name: "multi-device-desktop-phone" }],
});