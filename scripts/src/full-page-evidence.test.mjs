import assert from "node:assert/strict";
import { test } from "node:test";
import { captureFullPageEvidence } from "../../artifacts/run-calculator/e2e/full-page-evidence.mjs";

function fixture(size) {
  const screenshots = [];
  const attachments = [];
  return {
    page: {
      evaluate: async () => size,
      screenshot: async options => screenshots.push(options),
    },
    info: {
      outputPath: name => `/isolated/${name}`,
      attach: async (name, value) => attachments.push({ name, ...value }),
    },
    screenshots, attachments,
  };
}

test("ordinary evidence and Chromium's original full-page screenshot are unchanged", async () => {
  for (const [engine, size] of [["chromium", { width: 1280, height: 90000 }], ["webkit", { width: 1280, height: 900 }]]) {
    const f = fixture(size);
    await captureFullPageEvidence(f.page, f.info, "page.png", engine);
    assert.deepEqual(f.screenshots, [{ path: "/isolated/page.png", fullPage: true }]);
    assert.deepEqual(f.attachments, []);
  }
});

test("oversized WebKit evidence retains all pixels in unique bounded tiles and a map", async () => {
  const f = fixture({ width: 1280, height: 40001 });
  await captureFullPageEvidence(f.page, f.info, "page.png", "webkit");
  assert.equal(f.screenshots.length, 4);
  assert.equal(new Set(f.screenshots.map(s => s.path)).size, 4);
  const map = JSON.parse(f.attachments[0].body.toString());
  assert.deepEqual(map.size, { width: 1280, height: 40001 });
  let y = 0;
  for (const tile of map.tiles) {
    assert.equal(tile.y, y);
    assert.equal(tile.x, 0);
    assert.equal(tile.width, 1280);
    assert.ok(tile.height <= 12000);
    y += tile.height;
  }
  assert.equal(y, 40001);
  assert.deepEqual(f.screenshots.map(s => s.clip), map.tiles.map(({ file, ...clip }) => clip));
});

test("WebKit pages with sub-limit CSS height tile for device-scale headroom", async () => {
  const f = fixture({ width: 1280, height: 20000 });
  await captureFullPageEvidence(f.page, f.info, "page.png", "webkit");
  assert.equal(f.screenshots.length, 2);
  assert.deepEqual(f.screenshots.map(({ clip }) => clip.height), [12000, 8000]);
});
