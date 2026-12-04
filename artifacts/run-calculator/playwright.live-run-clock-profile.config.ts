import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";

const apiPort = "18083";
const webPort = "18084";
const databaseUrl = process.env.DATABASE_URL ?? "";
let disposableLocalDatabase = false;
try {
  const parsed = new URL(databaseUrl);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  disposableLocalDatabase =
    ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname)
    && /(?:^|[-_])(e2e|test|tests|tmp|temporary)(?:[-_]|$)/i.test(database);
} catch {
  // Fail closed below without exposing the database URL.
}

if (
  process.env.REPLIT_DEPLOYMENT === "1"
  || /^(production|prod)$/i.test(process.env.NODE_ENV ?? "")
  || !disposableLocalDatabase
) {
  throw new Error("Live-run clock profiling requires an isolated disposable database.");
}

process.env.BUILD_IDENTITY_MODE = "development";
const apiUrl = `http://127.0.0.1:${apiPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;

export default defineConfig({
  webServer: [
    {
      command:
        `cd ../api-server && NODE_ENV=development PORT=${apiPort} `
        + "DATABASE_POOL_MAX=24 DISABLE_BACKGROUND_AUXILIARY_SCHEDULERS=1 pnpm run start",
      url: `${apiUrl}/api/readyz`,
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command:
        `VITE_API_PROXY_TARGET=${apiUrl} PORT=${webPort} pnpm run dev -- --port ${webPort} --strictPort`,
      url: webUrl,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  testDir: "./e2e",
  testMatch: ["live-run-clock-profile.spec.ts"],
  timeout: 120_000,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  outputDir: "test-results/live-run-clock-profile",
  use: {
    baseURL: webUrl,
    timezoneId: "America/Chicago",
    headless: true,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [{
    name: "phone-chromium",
    use: {
      ...devices["Desktop Chrome"],
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      launchOptions: { executablePath: resolveChromiumExecutable() },
    },
  }],
  metadata: {
    purpose: "Compare Home Profiler commits with the one-second browser clock running and stopped",
    evidence: "Development React Profiler counts; durations are not production timings",
    viewport: "Chromium phone viewport emulation; not a physical device",
  },
});
