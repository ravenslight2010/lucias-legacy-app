import { defineConfig, devices } from "@playwright/test";
import { playwrightBaseConfig } from "./playwright.base.config";

// Each GitHub shard has its own PostgreSQL service, API and web process.
// Do not load the legacy release-evidence reporter: it assumes one complete
// serial run, and its retention infrastructure is not part of this archive.
// CI reports are test results, not signed/retained production release evidence.
// Keep this base independent of the release Chromium executable resolver:
// WebKit-only projects must not require a Chromium binary just to load config.
export default defineConfig({
  ...playwrightBaseConfig,
  // Keep the CI runner concurrency unchanged; shard distribution is controlled
  // by the individually parallel-capable, database-isolated test suites.
  workers: 1,
  // This read-only archive journey is excluded from the 240-case retained
  // release inventory, but belongs in ordinary 241-case GitHub coverage.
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
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
