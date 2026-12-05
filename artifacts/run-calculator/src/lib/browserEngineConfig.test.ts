// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

vi.mock("../../e2e/chromium", () => ({
  resolveChromiumExecutable: () => "/fixture/chromium",
}));
vi.mock("../../e2e/webkit-runtime", () => ({
  // Linux uses Playwright's native WebKit without a custom executable.
  webkitLaunchOptions: () => undefined,
}));
vi.mock("../../playwright.release-servers", () => ({
  releaseBrowserBaseUrl: () => "http://127.0.0.1:18084",
  releaseBrowserWebServers: () => undefined,
}));

import compatibility from "../../playwright.compatibility.config";

describe("compatibility browser engines", () => {
  it("does not leak the Chromium executable into common browser options", () => {
    expect(compatibility.use?.launchOptions?.executablePath).toBeUndefined();
  });

  it("uses the explicit Chromium executable only for Chromium projects", () => {
    const projects = compatibility.projects!.filter((project) => project.name?.endsWith("-chromium"));
    expect(projects).toHaveLength(4);
    for (const project of projects) {
      expect(project.use?.launchOptions?.executablePath).toBe("/fixture/chromium");
    }
  });

  it("lets every WebKit viewport select its native engine", () => {
    const projects = compatibility.projects!.filter((project) => project.name?.endsWith("-webkit"));
    expect(projects).toHaveLength(4);
    for (const project of projects) {
      expect(project.use?.defaultBrowserType).toBe("webkit");
      expect(project.use?.launchOptions?.executablePath).toBeUndefined();
    }
  });
});
