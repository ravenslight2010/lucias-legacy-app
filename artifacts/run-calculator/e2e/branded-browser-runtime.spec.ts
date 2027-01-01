import { expect, test } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

test("records the branded Google Chrome browser and runner identity", async ({
  page,
  browser,
}, testInfo) => {
  expect(testInfo.project.use.channel).toBe("chrome");
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  await expect(
    page.getByRole("heading", { name: /sign in to run calculator/i }),
  ).toBeVisible();

  const pageEvidence = await page.evaluate(() => ({
    userAgent: navigator.userAgent,
    vendor: navigator.vendor,
    title: document.title,
    appRootRendered: Boolean(document.querySelector("#root")?.childElementCount),
  }));
  expect(pageEvidence.userAgent).toMatch(/Chrome\//);
  expect(pageEvidence.vendor).toBe("Google Inc.");
  expect(pageEvidence.appRootRendered).toBe(true);

  const evidence = {
    browser: "Google Chrome",
    channel: testInfo.project.use.channel,
    version: browser.version(),
    operatingSystem: process.platform,
    project: testInfo.project.name,
    ...pageEvidence,
  };
  const outputDirectory = process.env.PLAYWRIGHT_BROWSER_EVIDENCE_DIR;
  if (outputDirectory) {
    mkdirSync(outputDirectory, { recursive: true });
    writeFileSync(
      path.join(outputDirectory, `${testInfo.project.name}.json`),
      `${JSON.stringify(evidence, null, 2)}\n`,
    );
  }
  await testInfo.attach("branded-browser-runtime.json", {
    body: JSON.stringify(evidence, null, 2),
    contentType: "application/json",
  });
});
