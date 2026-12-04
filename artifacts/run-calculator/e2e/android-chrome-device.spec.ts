import { expect, test } from "@playwright/test";

test("reports physical Android Chrome runtime evidence", async ({ page }, testInfo) => {
  await page.goto("/", { waitUntil: "domcontentloaded" });

  const evidence = await page.evaluate(() => ({
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    maxTouchPoints: navigator.maxTouchPoints,
    viewport: {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      visualViewportWidth: window.visualViewport?.width ?? null,
      visualViewportHeight: window.visualViewport?.height ?? null,
    },
    devicePixelRatio: window.devicePixelRatio,
  }));

  await testInfo.attach("android-chrome-device-evidence.json", {
    body: JSON.stringify(evidence, null, 2),
    contentType: "application/json",
  });

  expect(
    evidence.userAgent,
    "the configured device service must connect to Android Chrome",
  ).toMatch(/Android/i);
  expect(
    evidence.userAgent,
    "the configured device service must connect to Chrome",
  ).toMatch(/Chrome|CriOS/i);
  expect(
    evidence.maxTouchPoints,
    "the configured device service must expose touch input",
  ).toBeGreaterThan(0);
});
