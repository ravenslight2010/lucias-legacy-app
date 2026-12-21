import { defineConfig, devices } from "@playwright/test";
import { webkitLaunchOptions } from "./e2e/webkit-runtime";
import ciConfig from "./playwright.ci.config";

const webkitOptions = webkitLaunchOptions();
const isFocusedLocalRun = process.env.PLAYWRIGHT_WEBKIT_FOCUSED_LOCAL === "1";
const {
  use: inheritedUse,
  projects: _chromiumProjects,
  ...ciConfigWithoutUse
} = ciConfig;
const { launchOptions: _chromiumLaunchOptions, ...useWithoutChromium } =
  inheritedUse ?? {};

export default defineConfig(
  { ...ciConfigWithoutUse, use: useWithoutChromium },
  {
    metadata: {
      ...ciConfig.metadata,
      browserCiCalibration: {
        githubActions: process.env.GITHUB_ACTIONS === "true",
        imageOS: process.env.ImageOS ?? "unknown",
        architecture: process.arch,
        nodeMajor: Number(process.versions.node.split(".")[0]),
        sourceRun: `https://github.com/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`,
        sourceRevision: process.env.GITHUB_SHA ?? "",
      },
    },
    outputDir: isFocusedLocalRun
      ? "test-results/local-webkit-focused"
      : "test-results/ci-webkit",
    reporter: [
      ["list"],
      [
        "html",
        {
          outputFolder: isFocusedLocalRun
            ? "playwright-report/local-webkit-focused"
            : "playwright-report/ci-webkit",
          open: "never",
        },
      ],
      [
        "json",
        {
          outputFile: isFocusedLocalRun
            ? "playwright-report/local-webkit-focused-results.json"
            : "playwright-report/ci-webkit-results.json",
        },
      ],
    ],
    use: webkitOptions ? { launchOptions: webkitOptions } : {},
    projects: [
      {
        name: "webkit",
        use: {
          ...devices["Desktop Safari"],
          ...(webkitOptions ? { launchOptions: webkitOptions } : {}),
        },
      },
    ],
  },
);
