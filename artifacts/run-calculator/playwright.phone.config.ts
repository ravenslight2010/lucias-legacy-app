import { defineConfig, devices } from "@playwright/test";
import { releaseBrowserWebServers } from "./playwright.release-servers";
import { webkitLaunchOptions } from "./e2e/webkit-runtime";

const baseURL =
  process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`;
const webkitOptions = webkitLaunchOptions();

/**
 * Phone layout checks must never reuse the main Playwright configuration:
 * that suite's global setup clears today's live-day row to prepare specific
 * run-state scenarios. These checks only inspect the public sign-in flow and
 * isolated, newly-created test accounts, so they need no shared-data reset.
 */
export default defineConfig({
  webServer: releaseBrowserWebServers(),
  testDir: "./e2e",
  testMatch: [
    "live-sauce-dough-phone.spec.ts",
    "phone-layout.spec.ts",
    "management-performance.spec.ts",
    "sync-convergence.spec.ts",
  ],
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL,
    headless: true,
    trace: "on-first-retry",
    video: "off",
  },
  projects: [
    {
      name: "chromium",
      testMatch: ["live-sauce-dough-phone.spec.ts", "phone-layout.spec.ts"],
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
      },
    },
    {
      name: "phone-touch-emulation",
      testMatch: "phone-layout.spec.ts",
      use: {
        ...devices["Pixel 5"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
      },
    },
    {
      name: "webkit-update-layout",
      testMatch: "phone-layout.spec.ts",
      grep: /update dialog fits each viewport and restores navigation; QC owns the allergen footprint/,
      use: {
        ...devices["Desktop Safari"],
        ...(webkitOptions ? { launchOptions: webkitOptions } : {}),
      },
    },
    {
      name: "webkit-batch-due-notice",
      testMatch: "live-sauce-dough-phone.spec.ts",
      grep: /manual batch reminder stays docked, actionable, and out of the station navigation/,
      use: {
        ...devices["Desktop Safari"],
        ...(webkitOptions ? { launchOptions: webkitOptions } : {}),
      },
    },
    {
      name: "mobile-slow-network",
      testMatch: "management-performance.spec.ts",
      grep: /@mobile-slow-network/,
      use: {
        ...devices["Pixel 5"],
        launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH },
      },
    },
  ],
});
