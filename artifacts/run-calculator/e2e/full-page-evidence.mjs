/**
 * WebKit cannot encode a screenshot dimension above 32767px. Preserve every
 * part of a long page as bounded tiles instead of failing before the test's
 * assertions or truncating the diagnostic image. Other engines are unchanged.
 */
export async function captureFullPageEvidence(page, testInfo, name, engine) {
  const size = engine === "webkit" ? await page.evaluate(() => ({
    width: Math.max(document.documentElement.scrollWidth, document.body?.scrollWidth ?? 0, innerWidth),
    height: Math.max(document.documentElement.scrollHeight, document.body?.scrollHeight ?? 0, innerHeight),
  })) : null;
  if (!size || (size.width <= 32767 && size.height <= 32767)) {
    await page.screenshot({ path: testInfo.outputPath(name), fullPage: true });
    return;
  }
  const tiles = [];
  for (let y = 0; y < size.height; y += 12000) {
    for (let x = 0; x < size.width; x += 12000) {
      const file = tiles.length === 0 ? name : name.replace(/\.png$/i, `-tile-${tiles.length + 1}.png`);
      const clip = {
        x, y,
        width: Math.min(12000, size.width - x),
        height: Math.min(12000, size.height - y),
      };
      await page.screenshot({ path: testInfo.outputPath(file), fullPage: true, clip });
      tiles.push({ file, ...clip });
    }
  }
  await testInfo.attach(`${name} tile map`, {
    body: Buffer.from(JSON.stringify({ size, tiles }, null, 2)),
    contentType: "application/json",
  });
}
