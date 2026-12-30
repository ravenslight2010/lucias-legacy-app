import { defineConfig, devices } from "@playwright/test";
import { playwrightBaseConfig } from "./playwright.base.config";

// Each GitHub shard has its own PostgreSQL service, API and web process.
// Do not load the legacy release-evidence reporter: it assumes one complete
// serial run, and its retention infrastructure is not part of this archive.
// CI reports are test results, not signed/retained production release evidence.
// Honor an optional Chromium path for CI and local triage. WebKit CI imports
// this config and strips Chromium launch options, so do not resolve a binary
// eagerly while loading this shared config.
export default defineConfig({
  ...playwrightBaseConfig,
  // Keep the CI runner concurrency unchanged; shard distribution is controlled
  // by the individually parallel-capable, database-isolated test suites.
  workers: 1,
  // This read-only archive journey is excluded from the 240-case retained
  // release inventory, but belongs in ordinary 243-case GitHub coverage.
  testIgnore: (playwrightBaseConfig.testIgnore ?? []).filter(
    (pattern) => pattern !== "**/completed-history-archive.spec.ts",
  ),
  outputDir: "test-results/ci",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/ci", open: "never" }],
    ["json", { outputFile: "playwright-report/ci-results.json" }],
  ],
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
          ? {
            launchOptions: {
              executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
            },
          }
          : {}),
      },
    },
  ],
});
