import { defineConfig, devices } from "@playwright/test";
import { webkitLaunchOptions } from "./e2e/webkit-runtime";
import ciConfig from "./playwright.ci.config";

const webkitOptions = webkitLaunchOptions();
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
    outputDir: "test-results/ci-webkit",
    reporter: [
      ["list"],
      ["html", { outputFolder: "playwright-report/ci-webkit", open: "never" }],
      ["json", { outputFile: "playwright-report/ci-webkit-results.json" }],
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
