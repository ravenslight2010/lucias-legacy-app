import { chromium, webkit } from "@playwright/test";

for (const [name, engine] of [
  ["Chromium", chromium],
  ["WebKit", webkit],
]) {
  const browser = await engine.launch({ headless: true });
  try {
    console.log(`${name} launch: PASS (version ${browser.version()})`);
  } finally {
    await browser.close();
  }
}
