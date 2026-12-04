import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";

const apiPort = process.env.RELEASE_BROWSER_API_PORT ?? "18083";
const webPort = process.env.RELEASE_BROWSER_WEB_PORT ?? "18084";
const databaseUrl = process.env.DATABASE_URL ?? "";
let disposableLocalDatabase = false;
try {
  const parsed = new URL(databaseUrl);
  const database = decodeURIComponent(parsed.pathname.replace(/^\/+/, ""));
  disposableLocalDatabase =
    ["localhost", "127.0.0.1", "::1"].includes(parsed.hostname) &&
    /(?:^|[-_])(e2e|test|tests|tmp|temporary)(?:[-_]|$)/i.test(database);
} catch {
  // The guard below fails closed without showing the database URL.
}

if (
  process.env.REPLIT_DEPLOYMENT === "1" ||
  /^(production|prod)$/i.test(process.env.NODE_ENV ?? "") ||
  /^(production|prod)$/i.test(process.env.APP_ENV ?? "") ||
  !disposableLocalDatabase
) {
  throw new Error(
    "Run live-status recovery requires the isolated runner's disposable local database.",
  );
}

const apiUrl = `http://127.0.0.1:${apiPort}`;
const webUrl = `http://127.0.0.1:${webPort}`;
// Phone-sized Chromium only: the spec emulates network and lifecycle changes.
const chromiumProjects = [
  {
    name: "phone-chromium",
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  },
] as const;
export default defineConfig({
  // These servers consume the already-prepared publish build. The API is
  // started in development mode only to use the isolated test database.
  webServer: [
    {
      command:
        `cd ../api-server && NODE_ENV=development PORT=${apiPort} ` +
        "DATABASE_POOL_MAX=24 DISABLE_BACKGROUND_AUXILIARY_SCHEDULERS=1 " +
        "pnpm run start",
      url: `${apiUrl}/api/readyz`,
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command:
        `VITE_API_PROXY_TARGET=${apiUrl} PORT=${webPort} ` +
        "pnpm run serve -- --strictPort",
      url: webUrl,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
  testDir: "./e2e",
  testMatch: ["run-live-status-recovery.spec.ts"],
  timeout: 5 * 60_000,
  globalTimeout: 20 * 60_000,
  retries: 0,
  workers: 1,
  outputDir: "test-results/run-live-status-recovery",
  reporter: [["list"]],
  use: {
    baseURL: webUrl,
    headless: true,
    trace: "off",
    screenshot: "off",
    video: "off",
  },
  projects: [
    ...chromiumProjects.map(({ name, viewport, ...mobile }) => ({
      name,
      use: {
        ...devices["Desktop Chrome"],
        viewport,
        ...mobile,
        launchOptions: { executablePath: resolveChromiumExecutable() },
      },
    })),
  ],
  metadata: {
    buildMode: "production output prepared by build; not published or deployed",
    evidence: "browser emulation (Chromium phone viewport, emulated offline/background)",
    physicalAndroidChrome: "not verified",
    physicalIosSafariPwa: "not verified",
  },
});
