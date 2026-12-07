import { defineConfig } from "@playwright/test";

const baseURL =
  process.env.PLAYWRIGHT_CI_BASE_URL?.trim()
  || process.env.PLAYWRIGHT_BASE_URL?.trim();
const androidChromeWsEndpoint =
  process.env.PLAYWRIGHT_REAL_MOBILE_WS_ENDPOINT?.trim();

if (!baseURL) {
  throw new Error(
    "PLAYWRIGHT_CI_BASE_URL must point to an isolated test deployment for physical Android checks.",
  );
}
if (!androidChromeWsEndpoint) {
  throw new Error(
    "PLAYWRIGHT_REAL_MOBILE_WS_ENDPOINT must connect to physical Android Chrome.",
  );
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: "android-chrome-device.spec.ts",
  timeout: 60_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/android-chrome-device",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/android-chrome-device", open: "never" }],
  ],
  use: {
    baseURL,
    headless: true,
    trace: process.env.CI ? "off" : "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    connectOptions: {
      wsEndpoint: androidChromeWsEndpoint,
    },
  },
  projects: [{ name: "real-android-chrome" }],
});
