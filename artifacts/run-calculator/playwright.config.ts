import { defineConfig, devices } from "@playwright/test";
import { resolveChromiumExecutable } from "./e2e/chromium";
import { playwrightBaseConfig } from "./playwright.base.config";

export default defineConfig({
  ...playwrightBaseConfig,
  outputDir: "test-results/full",
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report/full", open: "never" }],
    ["./e2e/release-duration-reporter.ts"],
  ],
  use: {
    ...(playwrightBaseConfig.use ?? {}),
    launchOptions: {
      executablePath: resolveChromiumExecutable(),
    },
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
});
