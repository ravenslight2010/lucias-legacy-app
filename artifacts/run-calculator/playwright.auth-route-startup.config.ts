import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";

const webPort = process.env.AUTH_ROUTE_WEB_PORT ?? "18085";
const webUrl = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  webServer: {
    command:
      `./node_modules/.bin/vite preview --config vite.config.ts ` +
      `--host 127.0.0.1 --port ${webPort} --strictPort`,
    url: webUrl,
    reuseExistingServer: false,
    timeout: 120_000,
  },
  testDir: "./e2e",
  testMatch: "auth-route-startup.spec.ts",
  timeout: 180_000,
  retries: 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: webUrl,
    headless: true,
    serviceWorkers: "block",
    trace: "off",
    video: "off",
    launchOptions: {
      executablePath: resolveChromiumExecutable(),
    },
    ...devices["Desktop Chrome"],
  },
});
