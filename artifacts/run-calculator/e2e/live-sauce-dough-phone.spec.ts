/**
 * E2E: authenticated phone-sized smoke coverage for the live Sauce and Dough tabs.
 *
 * This intentionally exercises the rendered cards, not the timer/math helpers:
 * the passive barrel countdown, automatic staged-supply summary, correction
 * controls, plus the conditional Dough target-ball-weight readout are all
 * asserted through the browser.
 */

import { expect, test, type Page } from "@playwright/test";
import { selectCanonicalFixtureRun } from "./canonical-run-selection";
import {
  AuthorizedBrowserFixtures,
  DEFAULT_MANAGER_CAPABILITIES,
} from "./isolation";
import { MANUAL_SECTION_FIELDS } from "@workspace/sync-contract";
import type { FormValues } from "../src/types";


/**
 * E2E: authenticated phone-sized smoke coverage for the live Sauce and Dough tabs.
 *
 * This intentionally exercises the rendered cards, not the timer/math helpers:
 * the passive barrel countdown, automatic staged-supply summary, correction
 * controls, plus the conditional Dough target-ball-weight readout are all
 * asserted through the browser.
 */

const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const PASSWORD = "TestPass123!";
const API_BASE =
  process.env.PLAYWRIGHT_API_BASE_URL ??
  process.env.PLAYWRIGHT_BASE_URL ??
  `https://${process.env.REPLIT_DEV_DOMAIN}`;
let authorizedFixtures: AuthorizedBrowserFixtures;
let inventoryFixtureItems: Array<{ id: number; token: string }> = [];

test.beforeAll(async ({ playwright }) => {
  authorizedFixtures = await AuthorizedBrowserFixtures.create(
    playwright,
    API_BASE,
    SIGNUP_CODE,
  );
});

test.beforeEach(async () => {
  await authorizedFixtures.removeTodaySync([
    new Date().toISOString().slice(0, 10),
  ]);
});

test.afterEach(async ({ request }) => {
  for (const item of inventoryFixtureItems) {
    await request.delete(`/api/inventory/items/${item.id}`, {
      headers: { Cookie: `rc_auth=${item.token}` },
    });
  }
  inventoryFixtureItems = [];
});

test.afterAll(async () => {
  await authorizedFixtures?.cleanup({
    syncDates: [new Date().toISOString().slice(0, 10)],
  });
});

function uid(): string {
  return `e2e_live_tabs_${crypto.randomUUID().replace(/-/g, "").slice(0, 7)}`;
}

async function createAuthorizedServerFixture(
  username: string,
  valueOverrides: Partial<FormValues> = {},
  options: { startedAtOffsetMs?: number; manualDoughTracking?: boolean } = {},
): Promise<{ token: string; brand: string; flavor: string; runId: string; startedAt: number }> {
  const auth = await authorizedFixtures.createAccount({
    username,
    password: PASSWORD,
    capabilities: DEFAULT_MANAGER_CAPABILITIES,
  });

  const brand = `Frontline ${uid()}`;
  const flavor = "Phone Fixture";
  const key = `${brand.toLowerCase()}__${flavor.toLowerCase()}`;
  const runId = `frontline-run-${uid()}`;
  const now = Date.now();
  const startedAt = now - Math.max(0, options.startedAtOffsetMs ?? 0);
  const values = {
    casesNeeded: 500,
    pizzasPerCase: 1,
    casesPerSkid: 10,
    crustsPerCycle: 1,
    cycleSpeed: 60,
    speedAdjustment: 1,
    freezerTime: 0,
    // Keep Sauce visible but outside this App-only fixture's clock window.
    // A bought-as-is sauce uses sauceBarrelLbs for cadence; recipe rows would
    // instead make the one-pound recipe sum due during this test.
    frontlineRecipeName: "Fixture Sauce",
    frontlineRecipe: [],
    sauceOzPerPizza: 2,
    sauceBarrelLbs: 100_000,
    doughRecipeName: "Fixture Dough",
    doughRecipe: [{ ingredient: "Flour", lbs: 10 }],
    targetDoughballWeight: 10,
    doughballsPerTray: 6,
    doughBatchYield: 100,
    app1Type: "Cheese",
    app1OzPerPizza: 16,
    app1BatchLbs: 1,
    app1CheeseRecipeName: "Fixture App Cheese",
    app1CheeseRecipe: [{ ingredient: "Cheese", lbs: 1 }],
    app1BatchesMade: 0,
    app1BatchAnchorNetSec: 0,
    app1BatchCorrectionGeneration: 0,
    app1StockLbs: 0,
    app1StockAnchorNetSec: 0,
    app1StockCorrectionGeneration: 0,
    app1StockConsumedLbs: 0,
    ...valueOverrides,
  };
  await authorizedFixtures.seedBrandProfile(auth, {
    key,
    brand,
    flavor,
    values,
    updatedAt: now,
  });
  const date = new Date().toISOString().slice(0, 10);
  await authorizedFixtures.seedCanonicalTodaySnapshot({
    token: auth.token,
    senderId: `frontline-fixture-${username}`,
    date,
    payload: {
      dayState: {
        date,
        runs: [{
          id: runId,
          brand,
          flavor,
          startedAt,
          pausedAt: undefined,
          endedAt: undefined,
          metaUpdatedAt: now,
          seeded: false,
          ...(options.manualDoughTracking ? { autoTrackDisabled: true } : {}),
        }],
        currentIndex: 0,
        currentRunId: runId,
        resetAt: 0,
        substitutions: [],
        substitutionLog: [],
        stagedItems: {},
      },
      runValues: { [runId]: values },
      runValuesUpdatedAt: { [runId]: now },
      packagingProgress: {},
    },
  });
  return { token: auth.token, brand, flavor, runId, startedAt };
}

test("manual batch reminder stays docked, actionable, and out of the station navigation", async ({
  page,
}) => {
  const fixture = await createAuthorizedServerFixture(
    uid(),
    // Keep the second batch boundary well beyond this viewport/focus journey
    // so a genuinely new alert cannot look like a failed dismissal on a slow CI worker.
    { cycleSpeed: 10 },
    { startedAtOffsetMs: 10 * 60_000, manualDoughTracking: true },
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.context().addCookies([{
    name: "rc_auth",
    value: fixture.token,
    url: API_BASE,
  }]);
  const preferenceResponse = await page.request.post("/api/me/notification-prefs", {
    data: { prefs: { batchDue: false } },
  });
  expect(preferenceResponse.ok(), "could not set the fixture's browser-alert preference").toBe(true);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });

  const dock = page.getByTestId("batch-due-notice-dock");
  await expect(dock).toBeVisible({ timeout: 15_000 });
  const prefResponse = await page.request.get("/api/me");
  expect(prefResponse.ok()).toBe(true);
  const me = await prefResponse.json() as { notificationPrefs?: Record<string, boolean> };
  expect(me.notificationPrefs?.batchDue).toBe(false);

  const viewports = [
    { name: "320px phone portrait", width: 320, height: 740 },
    { name: "phone portrait", width: 390, height: 844 },
    { name: "phone landscape", width: 568, height: 320 },
    { name: "reduced-height phone viewport", width: 390, height: 420 },
    { name: "tablet portrait", width: 768, height: 1024 },
    { name: "tablet landscape", width: 1024, height: 768 },
    { name: "desktop", width: 1280, height: 800 },
  ] as const;

  for (const viewport of viewports) {
    await page.setViewportSize({ width: viewport.width, height: viewport.height });
    if (viewport.width < 640) {
      await expect(dock, viewport.name).toBeVisible();
    } else {
      await expect(dock, viewport.name).toBeHidden();
    }

    const layout = await page.evaluate(() => {
      const nav = document.querySelector<HTMLElement>(".station-nav");
      const toastViewport = document.querySelector<HTMLElement>(".toast-viewport");
      const shell = document.querySelector<HTMLElement>(".app-shell");
      const visibleDock = document.querySelector<HTMLElement>(
        '[data-testid="batch-due-notice-dock"]',
      );
      const navRect = nav?.getBoundingClientRect();
      const toastRect = toastViewport?.getBoundingClientRect();
      const dockRect = visibleDock?.getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        navTop: navRect?.top ?? null,
        navHeight: navRect?.height ?? null,
        toastBottom: toastRect?.bottom ?? null,
        dockTop: dockRect?.top ?? null,
        dockBottom: dockRect?.bottom ?? null,
        dockHeight: dockRect?.height ?? null,
        shellPaddingBottom: shell ? Number.parseFloat(getComputedStyle(shell).paddingBottom) : null,
      };
    });
    expect(layout.scrollWidth, `${viewport.name}: horizontal overflow`).toBeLessThanOrEqual(
      layout.viewportWidth + 1,
    );
    expect(layout.navTop, `${viewport.name}: station navigation missing`).not.toBeNull();
    expect(layout.toastBottom, `${viewport.name}: toast viewport missing`).not.toBeNull();
    expect(layout.toastBottom!, `${viewport.name}: toast viewport overlaps station navigation`)
      .toBeLessThanOrEqual(layout.navTop!);
    if (viewport.width < 640) {
      expect(layout.dockBottom!, `${viewport.name}: dock overlaps station navigation`)
        .toBeLessThan(layout.navTop!);
      expect(
        layout.shellPaddingBottom!,
        `${viewport.name}: page content does not clear the dock and navigation`,
      ).toBeGreaterThanOrEqual(layout.navHeight! + layout.dockHeight!);
      for (const testId of [
        "button-open-dough-from-batch-reminder",
        "button-dismiss-batch-reminder-dock",
      ]) {
        const target = await page.getByTestId(testId).boundingBox();
        expect(target, `${viewport.name}: ${testId} is missing`).not.toBeNull();
        expect(target!.height, `${viewport.name}: ${testId} is too short`).toBeGreaterThanOrEqual(44);
        expect(target!.width, `${viewport.name}: ${testId} is too narrow`).toBeGreaterThanOrEqual(44);
        expect(target!.x, `${viewport.name}: ${testId} leaves the viewport`).toBeGreaterThanOrEqual(0);
        expect(target!.x + target!.width, `${viewport.name}: ${testId} leaves the viewport`)
          .toBeLessThanOrEqual(viewport.width);
      }
    }
  }

  // A reduced-height viewport approximates the space available while a phone
  // keyboard is open; the fixed reminder actions must remain reachable.
  await page.setViewportSize({ width: 390, height: 420 });
  await expect(page.getByTestId("button-dismiss-batch-reminder-dock")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByTestId("tab-warehouse").click();
  await expect(page.getByTestId("tab-warehouse")).toHaveAttribute("data-state", "active");
  await expect(dock).toBeVisible();
  const openDough = page.getByTestId("button-open-dough-from-batch-reminder");
  await openDough.focus();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("button-dismiss-batch-reminder-dock")).toBeFocused();
  const focusOutlineWidth = await page.getByTestId("button-dismiss-batch-reminder-dock")
    .evaluate((element) => Number.parseFloat(getComputedStyle(element).outlineWidth));
  expect(focusOutlineWidth, "keyboard focus should remain visibly indicated").toBeGreaterThan(0);
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("tab-dough")).toHaveAttribute("data-state", "active");
  await expect(dock).toBeVisible();
  await page.getByTestId("button-dismiss-batch-reminder-dock").focus();
  await page.keyboard.press("Enter");
  await expect(dock).toBeHidden();
  await expect(page.getByTestId("input-batchesReady")).toHaveValue("0");
  await page.getByTestId("tab-run").click();
  await expect(page.getByRole("button", { name: /pause.?run/i })).toBeVisible();
});

async function runAuthoritativeAutoTrackTick(
  page: Page,
  nowMs: number,
  options: { rearm?: boolean; startOffsetMs?: number } = {},
): Promise<{ builtClaims: number; accepted: number; outcomes: Record<string, number> }> {
  const today = new Date().toISOString().slice(0, 10);
  const response = await page.request.post(`/api/sync/e2e/auto-track-tick?today=${today}`, {
    data: {
      nowMs,
      ...(options.rearm || options.startOffsetMs ? { rearm: true } : {}),
      ...(options.startOffsetMs ? { startOffsetMs: options.startOffsetMs } : {}),
    },
  });
  expect(
    response.ok(),
    `authoritative auto-track fixture tick failed: ${response.status()}`,
  ).toBe(true);
  const summary = await response.json() as {
    builtClaims: number;
    accepted: number;
    outcomes: Record<string, number>;
  };
  expect(Number.isInteger(summary.builtClaims), "tick response must report built claims").toBe(true);
  expect(Number.isInteger(summary.accepted), "tick response must report accepted events").toBe(true);
  expect(summary.outcomes, "tick response must report event outcomes").toBeDefined();
  return summary;
}

async function seedInventoryItem(
  page: Page,
  token: string,
  name: string,
  preparedSauce = false,
): Promise<void> {
  const key = preparedSauce ? "ingredient:Sauce:batches" : `ingredient:${name}:lbs`;
  if (preparedSauce) {
    // Prepared Sauce consumes the shared batch item, not a raw ingredient.
    // Never take ownership of (or later delete) an existing factory item.
    const existing = await page.request.get("/api/inventory", {
      headers: { Cookie: `rc_auth=${token}` },
    });
    expect(existing.ok(), "read inventory before owning a fixture item").toBe(true);
    const items = await existing.json() as Array<{ id: number; key: string }>;
    if (items.some((item) => item.key === key)) return;
  }
  const response = await page.request.post("/api/inventory/items", {
    headers: { Cookie: `rc_auth=${token}` },
    data: {
      key,
      category: "ingredient",
      name,
      unit: preparedSauce ? "batches" : "lbs",
    },
  });
  expect(
    response.ok(),
    `inventory fixture creation failed: ${response.status()}`,
  ).toBe(true);
  const body = await response.json() as { id: number };
  inventoryFixtureItems.push({ id: body.id, token });
}

test("Sauce and Dough live cards work at a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const username = uid();
  const sauceName = `Fixture Sauce ${username}`;
  const fixture = await createAuthorizedServerFixture(username, {
    casesNeeded: 10,
    pizzasPerCase: 1,
    sauceOzPerPizza: 2,
    sauceBarrelLbs: 2,
    sauceStockBarrels: 2,
    frontlineRecipeName: sauceName,
    frontlineRecipe: [{ ingredient: sauceName, lbs: 2 }],
  });
  await seedInventoryItem(page, fixture.token, sauceName);
  await page.context().addCookies([{
    name: "rc_auth",
    value: fixture.token,
    url: API_BASE,
  }]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await selectCanonicalFixtureRun(page, fixture.runId);
  await expect(page.getByTestId("sync-status-button")).toHaveAttribute(
    "aria-label",
    "Sync status: Confirmed",
    { timeout: 20_000 },
  );
  await expect(page.getByRole("button", { name: /pause.?run/i })).toBeVisible();

  await page.getByTestId("tab-sauce").click();
  const sauceOutput = page.getByTestId("output-sauce-batches");
  await expect(sauceOutput).toBeVisible();
  await expect(sauceOutput.locator("xpath=..")).toContainText(/Total .* consumed 0/);
  await expect(sauceOutput.locator("xpath=..")).toContainText("On line");
  await expect(sauceOutput.locator("xpath=..")).toContainText("ready");
  await expect(sauceOutput.locator("xpath=..")).toContainText("being made");
  await expect(page.getByTestId("tickbar-fill")).toBeVisible();

  // Barrel depletion remains a passive countdown. The old manual-advance
  // prompt and dismiss control must never appear.
  await expect(page.getByText(/start new barrel soon|barrel exhausted/i)).toHaveCount(0);
  await expect(page.getByTestId("button-dismiss-barrel-alert")).toHaveCount(0);

  const before = await sauceOutput.textContent();
  await sauceOutput.locator("xpath=../..")
    .getByRole("button", { name: "Increase consumed batches correction" })
    .click();
  await expect(sauceOutput).not.toHaveText(before ?? "");
  await expect(page.getByTestId("tickbar-fill")).toBeVisible();

  await page.getByTestId("tab-dough").click();
  await expect(page.getByTestId("text-target-ball-weight")).toHaveText("10 oz");
});

test("Sauce stock edits sync to a peer and persist after tab changes and reload", async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const username = uid();
  const sauceName = `Fixture Sauce ${username}`;
  const fixture = await createAuthorizedServerFixture(username, {
    casesNeeded: 10,
    pizzasPerCase: 1,
    sauceOzPerPizza: 2,
    sauceBarrelLbs: 2,
    frontlineRecipeName: sauceName,
    frontlineRecipe: [{ ingredient: sauceName, lbs: 2 }],
  });
  await page.context().addCookies([{
    name: "rc_auth",
    value: fixture.token,
    url: API_BASE,
  }]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await selectCanonicalFixtureRun(page, fixture.runId);
  // This journey isolates manual stock synchronization; pause automatic
  // depletion so time spent opening the peer and reloading cannot consume it.
  await page.getByRole("button", { name: /pause.?run/i }).click();
  await expect(page.getByRole("button", { name: /resume.?run/i })).toBeVisible();
  const readCanonicalPausedAt = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    expect(response.ok(), `canonical pause read failed: ${response.status()}`).toBe(true);
    const sync = await response.json() as {
      dayState?: { runs?: Array<{ id: string; pausedAt?: number }> };
    };
    return Number(sync.dayState?.runs?.find((run) => run.id === fixture.runId)?.pausedAt) || 0;
  };
  await expect.poll(readCanonicalPausedAt, { timeout: 8_000 }).toBeGreaterThan(0);
  const readCanonicalSauceStock = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    expect(response.ok(), `canonical stock read failed: ${response.status()}`).toBe(true);
    const sync = await response.json() as {
      runValues?: Record<string, { sauceStockBarrels?: number }>;
    };
    return sync.runValues?.[fixture.runId]?.sauceStockBarrels ?? Number.NaN;
  };
  // The server can validly consume stock before it acknowledges this browser's
  // Pause. Capture the paused canonical baseline instead of assuming no tick
  // won that race; the manual correction and peer checks remain exact.
  await expect.poll(readCanonicalSauceStock, { timeout: 8_000 }).toBeGreaterThan(0);
  const startingStock = await readCanonicalSauceStock();
  const startingStockText = `${startingStock.toFixed(1)} / 2.0 barrels`;
  await page.getByTestId("tab-sauce").click();
  await expect(page.getByTestId("sauce-stock-on-hand")).toContainText(startingStockText);
  const dailyNeeds = page.getByTestId("sauce-daily-needs");
  await expect(dailyNeeds).toContainText("Planned Sauce Demand — Today");
  await expect(dailyNeeds).toContainText("not remaining demand or on-line stock");
  await expect(dailyNeeds).toContainText(sauceName);

  await page.getByTestId("sauce-stock-decrease").click();
  const correctedStock = Math.max(0, Math.round((startingStock - 0.1) * 10) / 10);
  const correctedStockText = `${correctedStock.toFixed(1)} / 2.0 barrels`;
  await expect(page.getByTestId("sauce-stock-on-hand")).toContainText(correctedStockText);

  const peerContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    await peerContext.addCookies([{
      name: "rc_auth",
      value: fixture.token,
      url: API_BASE,
    }]);
    const peerPage = await peerContext.newPage();
    await peerPage.goto("/", { waitUntil: "domcontentloaded" });
    await peerPage.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
    await selectCanonicalFixtureRun(peerPage, fixture.runId);
    await peerPage.getByTestId("tab-sauce").click();
    await expect(peerPage.getByTestId("sauce-stock-on-hand")).toContainText(correctedStockText);

    await page.getByTestId("tab-run").click();
    await page.getByTestId("tab-sauce").click();
    await expect(page.getByTestId("sauce-stock-on-hand")).toContainText(correctedStockText);
    await peerPage.reload({ waitUntil: "domcontentloaded" });
    await peerPage.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
    await peerPage.getByTestId("tab-sauce").click();
    await expect(peerPage.getByTestId("sauce-stock-on-hand")).toContainText(correctedStockText);

    const today = new Date().toISOString().slice(0, 10);
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    expect(response.ok(), `canonical sync read failed: ${response.status()}`).toBe(true);
    const sync = await response.json() as {
      runValues?: Record<string, {
        sauceStockBarrels?: number;
        sauceStockInitialized?: boolean;
      }>;
    };
    expect(sync.runValues?.[fixture.runId]?.sauceStockBarrels).toBeCloseTo(correctedStock, 5);
    expect(sync.runValues?.[fixture.runId]?.sauceStockInitialized).toBe(true);
  } finally {
    await peerContext.close();
  }
});

test("Sauce automatic supply stays accurate after the final partial unit", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const username = uid();
  const sauceName = `Fixture Sauce ${username}`;
  const fixture = await createAuthorizedServerFixture(username, {
    // 10 × 32 oz plus the 30 lb buffer = 50 lb = 2.5 barrels. The short
    // cadence lets this browser fixture claim the final physical barrel while
    // the rendered demand remains fractional.
    casesNeeded: 10,
    crustsPerCycle: 1,
    cycleSpeed: 1,
    speedAdjustment: 1,
    freezerTime: 0,
    sauceOzPerPizza: 32,
    sauceBarrelLbs: 20,
    frontlineRecipeName: sauceName,
    frontlineRecipe: [{ ingredient: sauceName, lbs: 20 }],
    sauceBarrelsMade: 2,
    sauceBarrelAnchorNetSec: 0,
    sauceBarrelCorrectionGeneration: 0,
  });
  await seedInventoryItem(page, fixture.token, "Sauce", true);
  await page.context().addCookies([{
    name: "rc_auth",
    value: fixture.token,
    url: API_BASE,
  }]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await selectCanonicalFixtureRun(page, fixture.runId);
  await expect(page.getByRole("button", { name: /pause.?run/i })).toBeVisible();
  await page.getByTestId("tab-sauce").click();

  const sauceOutput = page.getByTestId("output-sauce-batches");
  const sauceCard = sauceOutput.locator("xpath=../..");
  await expect(sauceOutput).toContainText("0.00 barrels still to make");
  await expect(sauceCard).toContainText("Total 2.50 · consumed 2.00");
  await expect(sauceCard).toContainText("On line 0.50 · ready 0.00 · being made 0.00");

  // With a 20 lb barrel, 32 oz/pizza, and 1 ppm, the authoritative Sauce
  // cadence is 600 net seconds. The fixture starts at two consumed barrels so
  // this claim is the final physical barrel and must clamp to the fractional
  // 2.5-barrel requirement rather than overshooting the displayed total.
  const tick = await runAuthoritativeAutoTrackTick(page, fixture.startedAt + 600_000);
  expect(tick.accepted, JSON.stringify(tick)).toBeGreaterThan(0);
  expect(tick.outcomes.sauceConfigurationBlocked ?? 0, "prepared Sauce inventory must be configured").toBe(0);
  await page.waitForTimeout(250);

  const expectCompletedSauceCard = async () => {
    await expect(sauceOutput).toContainText("0.00 barrels still to make · done ✓");
    await expect(sauceCard).toContainText("Total 2.50 · consumed 2.50");
    await expect(sauceCard).toContainText("On line 0.00 · ready 0.00 · being made 0.00");
    await expect(page.getByText(/start new barrel soon|barrel exhausted/i)).toHaveCount(0);
    await expect(page.getByTestId("button-dismiss-barrel-alert")).toHaveCount(0);
  };

  await expectCompletedSauceCard();

  // Tabs unmount inactive content. The canonical progress must reconstruct the
  // same completed summary rather than relying on a tab-local barrel counter.
  await page.getByTestId("tab-dough").click();
  await page.getByTestId("tab-sauce").click();
  await expectCompletedSauceCard();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-sauce").waitFor({ state: "attached", timeout: 25_000 });
  await page.getByTestId("tab-sauce").click();
  await expectCompletedSauceCard();
});

test("Dough and Sauce phone quick checks share line-speed feedback across tab switches", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const username = uid();
  const fixture = await createAuthorizedServerFixture(username, {
    casesNeeded: 100,
    casesPerSkid: 10,
    pizzasPerCase: 1,
    crustsPerCycle: 1,
    cycleSpeed: 1,
    speedAdjustment: 1,
    freezerTime: 0,
  }, { startedAtOffsetMs: 120_000 });
  await page.context().addCookies([{
    name: "rc_auth",
    value: fixture.token,
    url: API_BASE,
  }]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await selectCanonicalFixtureRun(page, fixture.runId);
  await expect(page.getByRole("button", { name: /pause.?run/i })).toBeVisible();
  await expect(page.getByTestId("input-pizzasPerCase")).toHaveValue("1");
  await expect(page.getByTestId("input-casesPerSkid")).toHaveValue("10");
  await expect(page.getByTestId("input-cycleSpeed")).toHaveValue("1");

  // Each quick check contributes one signed case correction. The provider
  // must retain the first correction while the Dough surface unmounts and
  // Sauce mounts, then expose the resulting suggestion on Packaging.
  await page.getByTestId("tab-dough").click();
  await expect(page.getByTestId("btn-inc-packCases")).toBeVisible();
  await page.getByTestId("btn-inc-packCases").click();

  await page.getByTestId("tab-sauce").click();
  await expect(page.getByTestId("btn-inc-packCases")).toBeVisible();
  await page.getByTestId("btn-inc-packCases").click();

  await page.getByTestId("tab-packaging").click();
  await expect(page.getByTestId("speed-nudge-card")).toBeVisible();
  await expect(page.getByTestId("speed-nudge-card")).toContainText("Line Speed Suggestion");
});

test("Frontline App1 batch supply survives off-tab work, adjustment, pause, and reload", async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const manualSectionNetworkEvidence: string[] = [];
  page.on("request", (request) => {
    try {
      const url = new URL(request.url());
      if (url.pathname === "/api/sync/manual-section") {
        manualSectionNetworkEvidence.push(`${request.method()} ${url.pathname}`);
      }
    } catch {
      // Ignore non-URL requests.
    }
  });
  page.on("response", (response) => {
    try {
      const url = new URL(response.url());
      if (url.pathname === "/api/sync/manual-section") {
        manualSectionNetworkEvidence.push(
          `${response.request().method()} ${url.pathname} ${response.status()}`,
        );
      }
    } catch {
      // Ignore non-URL responses.
    }
  });
  page.on("requestfailed", (request) => {
    try {
      const url = new URL(request.url());
      if (url.pathname === "/api/sync/manual-section") {
        manualSectionNetworkEvidence.push(
          `${request.method()} ${url.pathname} failed: ${request.failure()?.errorText ?? "unknown"}`,
        );
      }
    } catch {
      // Ignore non-URL requests.
    }
  });
  const username = uid();
  const fixture = await createAuthorizedServerFixture(
    username,
    // One pre-existing pound keeps the first server-owned consumption from
    // emptying the only batch this scenario adds. The fixed usage also keeps
    // the refill below the two-batch capacity during the controlled ticks.
    { app1StockLbs: 1, app1OzPerPizza: 0.25 },
    { startedAtOffsetMs: 60_000 },
  );
  await page.context().addCookies([{
    name: "rc_auth",
    value: fixture.token,
    url: API_BASE,
  }]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await selectCanonicalFixtureRun(page, fixture.runId);
  await expect(page.getByRole("button", { name: /pause.?run/i })).toBeVisible();

  const readCanonicalApp1Values = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    expect(response.ok(), `canonical stock read failed: ${response.status()}`).toBe(true);
    const sync = await response.json() as {
      runValues?: Record<string, {
        app1StockLbs?: number;
        app1StockConsumedLbs?: number;
        app1StockAnchorNetSec?: number;
        app1StockCorrectionGeneration?: number;
        app1BatchesMade?: number;
        app1BatchLbs?: number;
        app1CheeseRecipe?: Array<{ lbs?: number }>;
      }>;
    };
    const values = sync.runValues?.[fixture.runId];
    expect(Number.isFinite(values?.app1StockLbs), "canonical App 1 stock must be present").toBe(true);
    expect(
      Number.isFinite(values?.app1StockConsumedLbs),
      "canonical App 1 consumption ledger must be present",
    ).toBe(true);
    expect(Number.isFinite(values?.app1BatchesMade), "canonical App 1 batch count must be present").toBe(true);
    const recipeBatchLbs = values?.app1CheeseRecipe?.reduce(
      (total, row) => total + (Number(row.lbs) || 0),
      0,
    ) ?? 0;
    const effectiveBatchWeightLbs = recipeBatchLbs > 0
      ? recipeBatchLbs
      : Number(values?.app1BatchLbs);
    expect(
      Number.isFinite(effectiveBatchWeightLbs) && effectiveBatchWeightLbs > 0,
      "canonical App 1 batch weight must be positive",
    ).toBe(true);
    return {
      ...(values as {
        app1StockLbs: number;
        app1StockConsumedLbs: number;
        app1BatchesMade: number;
      }),
      effectiveBatchWeightLbs,
    };
  };
  const readCanonicalStock = async () => (await readCanonicalApp1Values()).app1StockLbs;
  const readCanonicalApp1BatchesMade = async () =>
    (await readCanonicalApp1Values()).app1BatchesMade;
  const app1SectionMatchesCanonical = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    if (!response.ok()) return false;
    const sync = await response.json() as {
      runValues?: Record<string, Record<string, unknown>>;
    };
    const canonical = sync.runValues?.[fixture.runId];
    if (!canonical) return false;
    const local = await page.evaluate((id) => {
      try {
        const raw = localStorage.getItem(`run-calc-run-${id}`);
        return raw ? JSON.parse(raw) as Record<string, unknown> : null;
      } catch {
        return null;
      }
    }, fixture.runId);
    if (!local) return false;
    return MANUAL_SECTION_FIELDS.app1.every((field) =>
      Math.abs(Number(local[field] ?? 0) - Number(canonical[field] ?? 0)) < 1e-9,
    );
  };
  const readCanonicalPausedAt = async () => {
    const today = new Date().toISOString().slice(0, 10);
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    expect(response.ok(), `canonical pause read failed: ${response.status()}`).toBe(true);
    const sync = await response.json() as {
      dayState?: { runs?: Array<{ id: string; pausedAt?: number }> };
    };
    return Number(sync.dayState?.runs?.find((run) => run.id === fixture.runId)?.pausedAt) || 0;
  };
  const correctionEvidence: Array<Record<string, unknown>> = [];
  const stockEvidenceFields = [
    "app1StockLbs",
    "app1StockConsumedLbs",
    "app1StockAnchorNetSec",
    "app1StockCorrectionGeneration",
    "app1BatchesMade",
    "app1BatchAnchorNetSec",
    "app1BatchCorrectionGeneration",
  ] as const;
  const pickStockEvidence = (value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const record = value as Record<string, unknown>;
    return Object.fromEntries(stockEvidenceFields
      .filter((field) => Object.prototype.hasOwnProperty.call(record, field))
      .map((field) => [field, record[field]]));
  };
  page.on("request", (request) => {
    if (new URL(request.url()).pathname !== "/api/sync/manual-section") return;
    let body: Record<string, unknown>;
    try {
      body = request.postDataJSON() as Record<string, unknown>;
    } catch {
      return;
    }
    if (body.section !== "app1") return;
    correctionEvidence.push({
      phase: "request",
      section: body.section,
      stockAdjustment: body.stockAdjustment,
      values: pickStockEvidence(body.values),
      baseValues: pickStockEvidence(body.baseValues),
    });
  });
  page.on("response", (response) => {
    if (new URL(response.url()).pathname !== "/api/sync/manual-section") return;
    void response.json().then((body: Record<string, unknown>) => {
      const data = body.data as Record<string, unknown> | undefined;
      const runValues = data?.runValues as Record<string, unknown> | undefined;
      correctionEvidence.push({
        phase: "response",
        status: response.status(),
        code: body.code,
        outcome: body.outcome,
        values: pickStockEvidence(runValues?.[fixture.runId]),
      });
    }).catch(() => {
      correctionEvidence.push({ phase: "response", status: response.status() });
    });
  });
  const lifecycleNetworkEvidence: Array<Record<string, unknown>> = [];
  const lifecycleActiveRequests = new Map<object, Record<string, unknown>>();
  const lifecycleSyncPaths = new Set([
    "/api/sync/today",
    "/api/sync/operational-intents",
    "/api/sync/operational-intents/cursor",
    "/api/sync/manual-section",
    "/api/sync/auto-track/claim",
  ]);
  const recordLifecycleNetworkEvidence = (record: Record<string, unknown>) => {
    lifecycleNetworkEvidence.push(record);
    if (lifecycleNetworkEvidence.length > 40) lifecycleNetworkEvidence.shift();
  };
  page.on("request", (request) => {
    const path = new URL(request.url()).pathname;
    if (!lifecycleSyncPaths.has(path)) return;
    const evidence = {
      phase: "request",
      method: request.method(),
      path,
    };
    lifecycleActiveRequests.set(request, evidence);
    recordLifecycleNetworkEvidence(evidence);
  });
  page.on("response", (response) => {
    const path = new URL(response.url()).pathname;
    if (!lifecycleSyncPaths.has(path)) return;
    lifecycleActiveRequests.delete(response.request());
    recordLifecycleNetworkEvidence({
      phase: "response",
      method: response.request().method(),
      path,
      status: response.status(),
    });
  });
  page.on("requestfailed", (request) => {
    const path = new URL(request.url()).pathname;
    if (!lifecycleSyncPaths.has(path)) return;
    lifecycleActiveRequests.delete(request);
    recordLifecycleNetworkEvidence({
      phase: "request-failed",
      method: request.method(),
      path,
      failure: request.failure()?.errorText,
    });
  });
  const app1OnLine = page.getByTestId("output-app1-batches-on-line");
  const readApp1BatchesOnLine = async () =>
    Number.parseFloat((await app1OnLine.textContent()) ?? "");
  await page.getByTestId("tab-frontline").click();
  // The server snapshot can hydrate stock after the tab first renders. Wait for
  // the visible amount to agree with canonical stock before applying a refill,
  // so this assertion uses the real starting amount rather than a stale zero.
  await expect.poll(async () => {
    const [visible, canonical] = await Promise.all([
      readApp1BatchesOnLine(),
      readCanonicalApp1Values(),
    ]);
    return Math.abs(visible - canonical.app1StockLbs / canonical.effectiveBatchWeightLbs);
  }, { timeout: 8_000 }).toBeLessThan(0.005);
  const beforeRefill = await readCanonicalApp1Values();
  const stockBeforeRefill = beforeRefill.app1StockLbs;
  const batchWeightLbs = beforeRefill.effectiveBatchWeightLbs;
  const batchesBeforeRefill = await readApp1BatchesOnLine();
  // The stock ledger is in pounds, while the station control moves one
  // configured recipe batch at a time.
  await page.getByRole("button", { name: "Increase app1 batches on line" }).click();
  const stockAfterRefill = stockBeforeRefill + batchWeightLbs;
  await expect.poll(readCanonicalStock, { timeout: 8_000 }).toBeCloseTo(stockAfterRefill, 2);
  await expect.poll(readApp1BatchesOnLine, { timeout: 8_000 })
    .toBeCloseTo(batchesBeforeRefill + 1, 2);
  const syncStatusButton = page.getByTestId("sync-status-button");
  try {
    await expect(syncStatusButton).toHaveAttribute(
      "aria-label",
      "Sync status: Confirmed",
      { timeout: 15_000 },
    );
  } catch (error) {
    const pendingOutbox = await page.evaluate(() => {
      const prefix = "run-calculator:operational-intent-outbox:v1:pending:";
      const records: Array<Record<string, unknown>> = [];
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(prefix)) continue;
        try {
          const item = JSON.parse(localStorage.getItem(key) ?? "null") as Record<string, unknown> | null;
          if (!item) continue;
          records.push({
            action: item.action,
            state: item.state,
            hasFailure: typeof item.failure === "string" && item.failure.length > 0,
            attempts: item.attempts,
          });
        } catch {
          records.push({ state: "unreadable" });
        }
      }
      return records.slice(0, 20);
    });
    await testInfo.attach("frontline-sync-settle-diagnostics.json", {
      body: Buffer.from(JSON.stringify({
        syncStatus: await syncStatusButton.getAttribute("aria-label"),
        manualSectionEvents: manualSectionNetworkEvidence.slice(-20)
          .map((event) => event.split(" failed:")[0]),
        lifecycleEvents: lifecycleNetworkEvidence.slice(-40).map((event) => ({
          phase: event.phase,
          method: event.method,
          path: event.path,
          status: event.status,
        })),
        pendingOutbox,
        data: "Synthetic fixture diagnostics; payloads and credentials omitted.",
      }, null, 2)),
      contentType: "application/json",
    }).catch(() => {});
    throw error;
  }
  // Confirm the manual correction against real server time before using
  // accelerated server ticks; synthetic future ticks would correctly fail
  // the API's correction-anchor validation.
  await page.getByTestId("tab-run").click();
  await page.getByRole("button", { name: /pause.?run/i }).click();
  await expect(page.getByRole("button", { name: /resume.?run/i })).toBeVisible();
  await expect.poll(readCanonicalPausedAt, { timeout: 8_000 }).toBeGreaterThan(0);
  await page.getByTestId("tab-frontline").click();
  await expect.poll(async () => {
    const [visible, canonical] = await Promise.all([
      readApp1BatchesOnLine(),
      readCanonicalStock(),
    ]);
    return Math.abs(visible - canonical);
  }, { timeout: 8_000 }).toBeLessThan(0.005);
  const stockBeforeCorrectionSetup = await readCanonicalStock();
  if (stockBeforeCorrectionSetup < batchWeightLbs - 0.005) {
    await page.getByRole("button", { name: "Increase app1 batches on line" }).click();
    await expect.poll(readCanonicalStock, { timeout: 8_000 })
      .toBeCloseTo(stockBeforeCorrectionSetup + batchWeightLbs, 2);
    await expect.poll(async () => Math.abs(
      await readApp1BatchesOnLine() - await readCanonicalStock() / batchWeightLbs,
    ), { timeout: 8_000 }).toBeLessThan(0.005);
  }

  // A manual correction removes one batch unit without changing the completed
  // run's production counters. Wait for the entire section baseline, not only
  // the displayed stock total, so WebKit cannot submit a stale generation or
  // anchor while its sync-event reconciliation is still being painted.
  await expect.poll(app1SectionMatchesCanonical, {
    timeout: 10_000,
    message: "App 1 manual-section baseline did not converge before correction",
  }).toBe(true);
  const beforeCorrection = await readCanonicalApp1Values();
  const stockBeforeCorrection = beforeCorrection.app1StockLbs;
  const batchWeightBeforeCorrection = beforeCorrection.effectiveBatchWeightLbs;
  const visibleBatchesBeforeCorrection = await readApp1BatchesOnLine();
  expect(stockBeforeCorrection).toBeGreaterThanOrEqual(batchWeightBeforeCorrection);
  const manualCorrectionResponsePromise = page.waitForResponse((response) => {
    const request = response.request();
    if (request.method() !== "POST") return false;
    try {
      const body = request.postDataJSON() as {
        stockAdjustment?: { deltaLbs?: unknown };
      };
      return new URL(response.url()).pathname.endsWith("/api/sync/manual-section")
        && typeof body.stockAdjustment?.deltaLbs === "number"
        && Number.isFinite(body.stockAdjustment.deltaLbs)
        && body.stockAdjustment.deltaLbs < 0;
    } catch {
      return false;
    }
  });
  await page.getByRole("button", { name: "Decrease app1 batches on line" }).click();
  let manualCorrectionResponse: import("@playwright/test").Response;
  try {
    manualCorrectionResponse = await manualCorrectionResponsePromise;
  } catch (error) {
    await testInfo.attach("frontline-manual-section-network-evidence.json", {
      body: Buffer.from(JSON.stringify({
        browser: testInfo.project.name,
        events: manualSectionNetworkEvidence,
        data: "synthetic fixture; request bodies and credentials omitted",
      }, null, 2)),
      contentType: "application/json",
    }).catch(() => {});
    throw error;
  }
  const correctionRequest = manualCorrectionResponse.request().postDataJSON() as {
    section?: unknown;
    values?: Record<string, unknown>;
    baseValues?: Record<string, unknown>;
    stockAdjustment?: { deltaLbs?: unknown };
  };
  const stockAtClick = correctionRequest.baseValues?.app1StockLbs;
  if (typeof stockAtClick !== "number" || !Number.isFinite(stockAtClick)) {
    throw new Error("The manual App1 correction must include the click-time stock baseline.");
  }
  const requestedCorrectionDelta = correctionRequest.stockAdjustment?.deltaLbs;
  if (typeof requestedCorrectionDelta !== "number" || !Number.isFinite(requestedCorrectionDelta)) {
    throw new Error("The manual App1 correction must include a finite stock delta.");
  }
  const expectedCorrectionDelta = -Math.min(batchWeightBeforeCorrection, stockAtClick);
  if (Math.abs(requestedCorrectionDelta - expectedCorrectionDelta) >= 0.005) {
    console.error("[app1 manual correction units]", JSON.stringify({
      stockBeforeCorrection,
      stockAtClick,
      batchWeightBeforeCorrection,
      visibleBatchesBeforeCorrection,
      requestedCorrectionDelta,
      expectedCorrectionDelta,
    }));
  }
  expect(requestedCorrectionDelta).toBeCloseTo(expectedCorrectionDelta, 2);
  const manualCorrectionBody = await manualCorrectionResponse.json() as {
    outcome?: string;
    code?: string;
    canonicalRevision?: number;
    serverTime?: number;
    data?: {
      runValues?: Record<string, unknown>;
      dayState?: { runs?: Array<Record<string, unknown>> };
    };
  };
  if (manualCorrectionResponse.status() !== 200) {
    const canonicalValues = manualCorrectionBody.data?.runValues?.[fixture.runId];
    const canonicalRun = manualCorrectionBody.data?.dayState?.runs?.find(
      (candidate) => candidate.id === fixture.runId,
    );
    await testInfo.attach("frontline-manual-correction-rejection.json", {
      body: Buffer.from(JSON.stringify({
        browser: testInfo.project.name,
        request: {
          section: correctionRequest.section,
          stockAdjustment: correctionRequest.stockAdjustment,
          values: pickStockEvidence(correctionRequest.values),
          baseValues: pickStockEvidence(correctionRequest.baseValues),
        },
        response: {
          status: manualCorrectionResponse.status(),
          code: manualCorrectionBody.code,
          outcome: manualCorrectionBody.outcome,
          canonicalRevision: manualCorrectionBody.canonicalRevision,
          serverTime: manualCorrectionBody.serverTime,
          run: canonicalRun ? {
            startedAt: canonicalRun.startedAt ?? null,
            pausedAt: canonicalRun.pausedAt ?? null,
            endedAt: canonicalRun.endedAt ?? null,
            metaUpdatedAt: canonicalRun.metaUpdatedAt ?? null,
          } : null,
          values: pickStockEvidence(canonicalValues),
        },
        data: "synthetic fixture evidence; credentials and unrelated fields omitted",
      }, null, 2)),
      contentType: "application/json",
    }).catch(() => {});
  }
  expect(manualCorrectionResponse.status(), JSON.stringify(manualCorrectionBody)).toBe(200);
  expect(manualCorrectionBody.outcome).toBe("accepted");
  const correctedStockCeiling =
    Math.max(0, stockAtClick - batchWeightBeforeCorrection) + 0.011;
  let correctedStock = Number.NaN;
  try {
    await expect.poll(readCanonicalStock, { timeout: 8_000 })
      .toBeLessThanOrEqual(correctedStockCeiling);
    correctedStock = await readCanonicalStock();
    await expect.poll(readApp1BatchesOnLine, { timeout: 8_000 })
      .toBeCloseTo(correctedStock / batchWeightBeforeCorrection, 2);
  } catch (error) {
    console.error("[app1 manual correction diagnostic]", JSON.stringify({
      stockBeforeCorrection,
      batchWeightBeforeCorrection,
      visibleBatchesBeforeCorrection,
      correctedStock,
      canonicalAfter: pickStockEvidence(await readCanonicalApp1Values()),
      correctionEvidence,
    }));
    throw error;
  }

  // A server tick while paused must leave the corrected canonical stock alone.
  const stockAfterPausedCorrection = await readCanonicalStock();
  await runAuthoritativeAutoTrackTick(page, Date.now());
  await expect.poll(readCanonicalStock).toBeCloseTo(stockAfterPausedCorrection, 2);
  await page.getByTestId("tab-run").click();
  const resumeEvidenceStart = lifecycleNetworkEvidence.length;
  await page.getByRole("button", { name: /resume.?run/i }).click();
  try {
    await expect(page.getByRole("button", { name: /pause.?run/i })).toBeVisible();
  } catch (error) {
    const localOutboxEvidence = await page.evaluate(() => {
      const pendingPrefix = "run-calculator:operational-intent-outbox:v1:pending:";
      const records: Array<Record<string, unknown>> = [];
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(pendingPrefix)) continue;
        try {
          const item = JSON.parse(localStorage.getItem(key) ?? "null") as Record<string, unknown> | null;
          if (!item) continue;
          records.push({
            action: item.action,
            state: item.state,
            failure: item.failure,
            attempts: item.attempts,
            retryDelayMs: typeof item.nextRetryAt === "number"
              ? Math.max(0, item.nextRetryAt - Date.now())
              : undefined,
          });
        } catch {
          records.push({ state: "unreadable" });
        }
      }
      return records.slice(0, 20);
    });
    console.error("[lifecycle resume diagnostic]", JSON.stringify({
      network: lifecycleNetworkEvidence.slice(resumeEvidenceStart),
      inFlight: [...lifecycleActiveRequests.values()],
      pendingOutbox: localOutboxEvidence,
    }));
    throw error;
  }
  const app1ValuesBeforeTicks = await readCanonicalApp1Values();
  const consumedBeforeTicks = app1ValuesBeforeTicks.app1StockConsumedLbs;
  const batchesBeforeTick = app1ValuesBeforeTicks.app1BatchesMade;
  // Keep the client tracker from advancing independently while the server tick
  // uses current server time. Freeze Date without replacing timers or SSE callbacks.
  await page.evaluate(() => {
    const fixedNow = Date.now();
    const OriginalDate = window.Date;
    window.Date = new Proxy(OriginalDate, {
      construct(target, args) {
        return args.length === 0
          ? new target(fixedNow)
          : Reflect.construct(target, args);
      },
      apply(target, _this, args) {
        return args.length === 0
          ? new target(fixedNow).toString()
          : Reflect.apply(target, target, args);
      },
      get(target, property, receiver) {
        if (property === "now") return () => fixedNow;
        const value = Reflect.get(target, property, receiver);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
  });

  // Automatic stock depletion is server-owned: App 1 updates while another
  // station is mounted, then the canonical value is visible on return.
  await page.getByTestId("tab-dough").click();
  await expect(page.getByTestId("text-target-ball-weight")).toHaveText("10 oz");
  // The refill resets its consumption anchor. Advance only the server fixture
  // clock so the authoritative tick is due without racing the client tracker.
  let serverTickNowMs = Date.now();
  const tick = await runAuthoritativeAutoTrackTick(page, serverTickNowMs, {
    rearm: true,
    startOffsetMs: 60_000,
  });
  expect(tick.accepted, JSON.stringify(tick)).toBeGreaterThan(0);
  // The server consumes stock in quarter-batch cadence steps. Keep running
  // deterministic due passes until both consumption and production are observed.
  let consumedAfterTicks = (await readCanonicalApp1Values()).app1StockConsumedLbs;
  let batchesAfterTicks = await readCanonicalApp1BatchesMade();
  for (
    let pass = 0;
    pass < 8 && (
      consumedAfterTicks <= consumedBeforeTicks
      || batchesAfterTicks <= batchesBeforeTick
    );
    pass++
  ) {
    if (pass > 0) {
      // A repeated request at the same timestamp cannot make the next quarter
      // stock step due. Advance one stock cadence per pass on the server clock.
      serverTickNowMs += 20_000;
      await runAuthoritativeAutoTrackTick(page, serverTickNowMs);
    }
    const current = await readCanonicalApp1Values();
    consumedAfterTicks = current.app1StockConsumedLbs;
    batchesAfterTicks = current.app1BatchesMade;
  }
  expect(
    batchesAfterTicks,
    "server batch production should resume after stock capacity opens",
  ).toBeGreaterThan(batchesBeforeTick);
  expect(
    consumedAfterTicks,
    "server stock consumption ledger should advance",
  ).toBeGreaterThan(consumedBeforeTicks);

  await page.getByTestId("tab-sauce").click();
  await expect(page.getByTestId("output-sauce-batches")).toBeVisible();
  await page.getByTestId("tab-frontline").click();
  await expect.poll(async () => {
    const [visible, canonical] = await Promise.all([
      readApp1BatchesOnLine(),
      readCanonicalStock(),
    ]);
    return Math.abs(visible - canonical);
  }, { timeout: 8_000 }).toBeLessThan(0.005);

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-frontline").waitFor({ state: "attached", timeout: 25_000 });
  await page.getByTestId("tab-frontline").click();
  // Once resumed, normal automatic tracking may advance before the page
  // reloads. Verify hydration against the canonical value rather than freezing
  // a running counter at the earlier paused snapshot.
  await expect.poll(async () => {
    const [visibleBatches, canonical] = await Promise.all([
      readApp1BatchesOnLine(),
      readCanonicalApp1Values(),
    ]);
    return Math.abs(
      visibleBatches - canonical.app1StockLbs / canonical.effectiveBatchWeightLbs,
    );
  }, { timeout: 15_000 }).toBeLessThan(0.005);
  await page.getByTestId("tab-packaging").click();
  await expect(page.getByTestId("tab-sauce")).toBeAttached();
  await expect(page.getByTestId("tab-dough")).toBeAttached();
  await expect(page.getByTestId("tab-packaging")).toBeAttached();
});
