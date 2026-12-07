import { defineConfig } from "@playwright/test";
import releaseConfig from "./playwright.config";

// Each GitHub shard has its own PostgreSQL service, API and web process.
// Do not load the legacy release-evidence reporter: it assumes one complete
// serial run, and its retention infrastructure is not part of this archive.
// CI reports are test results, not signed/retained production release evidence.
export default defineConfig(releaseConfig, {
  // Keep the CI runner concurrency unchanged; shard distribution is controlled
  // by the individually parallel-capable, database-isolated test suites.
  workers: 1,
  // This read-only archive journey is excluded from the 247-case retained
  // release inventory, but belongs in ordinary 248-case GitHub coverage.
  testIgnore: (releaseConfig.testIgnore as string[]).filter(
    (pattern) => pattern !== "**/completed-history-archive.spec.ts",
  ),
  outputDir: "test-results/ci",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/ci", open: "never" }],
    ["json", { outputFile: "playwright-report/ci-results.json" }],
  ],
  // CI evidence is shared as an Actions artifact. Keep screenshots and reports,
  // but do not upload raw traces that can contain authenticated session cookies.
  use: {
    trace: "off",
  },
});
