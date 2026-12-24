import { expect, test } from "@playwright/test";
import {
  observeWebKitResizeEvidence,
  WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE,
} from "./webkit-resize-observer-evidence";

test("captures resize-loop evidence with a serialized init-script argument", async ({ page }) => {
  const evidence = await observeWebKitResizeEvidence(page);
  await page.goto("data:text/html,<title>resize evidence</title>");
  await page.evaluate((message) => {
    window.dispatchEvent(new ErrorEvent("error", { message }));
  }, WEBKIT_RESIZE_OBSERVER_LOOP_MESSAGE);

  await expect.poll(() => evidence.length).toBe(1);
  expect(JSON.parse(evidence[0])).toMatchObject({ warnings: 1 });
});
