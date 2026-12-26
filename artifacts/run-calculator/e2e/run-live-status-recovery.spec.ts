/**
 * Browser-emulation regression for the phone report where the app came back
 * online but Run kept showing "Offline". A mobile browser's own EventSource
 * reconnect can stay pending indefinitely after a network change; the app
 * must replace it, show an accurate status meanwhile, and keep exactly one
 * live stream. (Pending-change persistence across the outage is covered by
 * the unit and wake-retry suites.)
 *
 * This runs in desktop Chromium with a phone viewport and emulated
 * offline/background transitions. It is not physical Android/iOS evidence.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  AuthorizedBrowserFixtures,
  DEFAULT_MANAGER_CAPABILITIES,
  requireIsolatedTestDatabase,
} from "./isolation";

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const API_BASE = process.env.PLAYWRIGHT_API_BASE_URL ?? "http://127.0.0.1:18083";
const LIVE = /^(Confirmed server baseline|Provisional — awaiting server confirmation)$/;
const OFFLINE = "Offline — local projection";
const RECONNECTING = "Reconnecting — local projection";

let fixtures: AuthorizedBrowserFixtures | undefined;

test.beforeEach(async ({ playwright }) => {
  requireIsolatedTestDatabase("Run live-status recovery");
  if (!SIGNUP_CODE) throw new Error("STAFF_SIGNUP_CODE must be configured for Run live-status recovery.");
  fixtures = await AuthorizedBrowserFixtures.create(playwright, API_BASE, SIGNUP_CODE);
});

test.afterEach(async () => {
  const current = fixtures;
  fixtures = undefined;
  await current?.cleanup();
});

declare global {
  interface Window {
    __liveSync?: {
      stallNew: boolean;
      sources: Array<EventSource & {
        __stall(): void; __silence(): void; __pulses: number;
        __closedByApp: boolean; __stalled: boolean;
      }>;
    };
  }
}

/**
 * Wraps EventSource so the test can model a mobile browser whose own
 * reconnect never completes: a stalled source drops its real connection,
 * reports an error, and then stays CONNECTING forever. Only the app's own
 * close()/replace logic can recover from that.
 */
async function instrumentLiveSync(context: BrowserContext): Promise<void> {
  await context.addInitScript(() => {
    const Native = window.EventSource;
    const state = { stallNew: false, sources: [] as never[] };
    window.__liveSync = state as never;
    class TrackedEventSource extends Native {
      __stalled = false;
      __silent = false;
      __pulses = 0;
      __closedByApp = false;
      constructor(url: string | URL, init?: EventSourceInit) {
        super(url, init);
        (state.sources as unknown[]).push(this);
        this.addEventListener("sync-heartbeat", () => { this.__pulses++; });
        if (state.stallNew) setTimeout(() => this.__stall(), 0);
      }
      override get readyState(): number {
        return this.__silent ? 1 : this.__stalled ? 0 : super.readyState;
      }
      __stall(): void {
        if (this.__stalled || this.__closedByApp) return;
        this.__stalled = true;
        super.close();
        this.onerror?.call(this, new Event("error"));
      }
      __silence(): void {
        // Model a black-holed path: no more frames, no error, still OPEN.
        this.__silent = true;
        super.close();
      }
      override close(): void {
        this.__closedByApp = true;
        super.close();
      }
    }
    window.EventSource = TrackedEventSource as typeof EventSource;
  });
}

async function stallLiveSync(page: Page, options: { current: boolean; future: boolean }): Promise<void> {
  await page.evaluate(({ current, future }) => {
    const state = window.__liveSync!;
    state.stallNew = future;
    if (current) for (const source of state.sources) source.__stall();
  }, options);
}

/** Streams the app has not closed: exactly one, and open, after recovery. */
async function liveSyncStreams(page: Page) {
  return page.evaluate(() => {
    const sources = window.__liveSync!.sources;
    const notClosed = sources.filter((source) => !source.__closedByApp);
    return {
      started: sources.length,
      notClosed: notClosed.length,
      open: notClosed.filter((source) => source.readyState === 1).length,
    };
  });
}

async function setPageHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((nextHidden) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => nextHidden });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => (nextHidden ? "hidden" : "visible"),
    });
    document.dispatchEvent(new Event("visibilitychange"));
    if (!nextHidden) window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: false }));
  }, hidden);
}

async function signIn(context: BrowserContext): Promise<Page> {
  const account = await fixtures!.createAccount({
    password: PASSWORD,
    capabilities: DEFAULT_MANAGER_CAPABILITIES,
  });
  const page = await context.newPage();
  await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
  await page.locator("#username").fill(account.username);
  await page.locator("#password").fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByTestId("tab-run")).toHaveAttribute("data-state", "active", { timeout: 45_000 });
  return page;
}

test("Run leaves Offline after a stalled reconnect and keeps one live stream", async ({ browser, browserName }, testInfo) => {
  test.skip(!["phone-chromium", "chromium", "webkit"].includes(testInfo.project.name),
    "[skip condition: ![\"phone-chromium\", \"chromium\", \"webkit\"].includes(testInfo.project.name)] This journey runs in the phone lane and both full-browser projects.");
  test.setTimeout(180_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  try {
    await instrumentLiveSync(context);
    const page = await signIn(context);
    const badge = page.getByTestId("operational-state-badge").first();
    await expect(badge).toHaveText(LIVE, { timeout: 30_000 });

    // 1. Network drops and the live stream with it: the badge says Offline.
    await context.setOffline(true);
    await stallLiveSync(page, { current: true, future: true });
    await expect(badge).toHaveText(OFFLINE, { timeout: 15_000 });

    // 2. Network returns, but every reconnect the browser makes hangs.
    //    Previously this showed "Offline" with no end.
    await context.setOffline(false);
    await expect(badge).toHaveText(RECONNECTING, { timeout: 15_000 });
    await page.waitForTimeout(3_000);
    await expect(badge).toHaveText(RECONNECTING);

    // 3. The network path heals. With no reload, tap, or foreground event,
    //    the app's own bound must replace the hung stream.
    await stallLiveSync(page, { current: false, future: false });
    const healedAt = Date.now();
    await expect(badge).toHaveText(LIVE, { timeout: 30_000 });
    const recoveryMs = Date.now() - healedAt;
    await expect.poll(async () => (await liveSyncStreams(page)).notClosed, { timeout: 10_000 }).toBe(1);
    const streams = await liveSyncStreams(page);
    expect(streams.open).toBe(1);
    console.log("RUN_LIVE_STATUS_RECOVERY", JSON.stringify({
      scenario: "stalled-reconnect-watchdog",
      recoveryMs,
      ...streams,
      evidence: `Playwright ${browserName} (phone viewport); not a physical device`,
    }));
  } finally {
    await context.close();
  }
});

test("returning to the foreground replaces a stalled reconnect at once", async ({ browser, browserName }, testInfo) => {
  test.skip(!["phone-chromium", "chromium", "webkit"].includes(testInfo.project.name),
    "[skip condition: ![\"phone-chromium\", \"chromium\", \"webkit\"].includes(testInfo.project.name)] This journey runs in the phone lane and both full-browser projects.");
  test.setTimeout(180_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  try {
    await instrumentLiveSync(context);
    const page = await signIn(context);
    const badge = page.getByTestId("operational-state-badge").first();
    await expect(badge).toHaveText(LIVE, { timeout: 30_000 });

    // The phone is backgrounded and the stream drops; the browser's own
    // reconnect hangs. A hidden page waits for the foreground signal.
    await setPageHidden(page, true);
    await stallLiveSync(page, { current: true, future: true });
    await expect(badge).toHaveText(RECONNECTING, { timeout: 10_000 });
    await page.waitForTimeout(4_000);
    await expect.poll(async () => (await liveSyncStreams(page)).started).toBe(1);

    // Coming back must restart at once, not wait for the 15 s watchdog.
    await stallLiveSync(page, { current: false, future: false });
    const resumedAt = Date.now();
    await setPageHidden(page, false);
    await expect(badge).toHaveText(LIVE, { timeout: 10_000 });
    const recoveryMs = Date.now() - resumedAt;
    expect(recoveryMs).toBeLessThan(8_000);
    await expect.poll(async () => (await liveSyncStreams(page)).notClosed, { timeout: 10_000 }).toBe(1);
    const streams = await liveSyncStreams(page);
    expect(streams.open).toBe(1);
    console.log("RUN_LIVE_STATUS_RECOVERY", JSON.stringify({
      scenario: "foreground-resume",
      recoveryMs,
      ...streams,
      evidence: `Playwright ${browserName} (phone viewport); not a physical device`,
    }));
  } finally {
    await context.close();
  }
});

test("an OPEN but silent stream recovers without a tap or duplicate connection", async ({ browser, browserName }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: "block",
  });
  try {
    await instrumentLiveSync(context);
    const page = await signIn(context);
    const badge = page.getByTestId("operational-state-badge").first();
    await expect(badge).toHaveText(LIVE, { timeout: 30_000 });
    // Actual named server pulses on an idle day, not synthetic test pulses.
    await expect.poll(() => page.evaluate(
      () => window.__liveSync!.sources[0].__pulses,
    ), { timeout: 25_000 }).toBeGreaterThanOrEqual(2);
    expect((await liveSyncStreams(page)).started).toBe(1);
    await page.evaluate(() => window.__liveSync!.sources[0].__silence());
    expect(await page.evaluate(() => window.__liveSync!.sources[0].readyState)).toBe(1);
    const silencedAt = Date.now();
    await expect.poll(async () => (await liveSyncStreams(page)).started, { timeout: 60_000 }).toBe(2);
    await expect(badge).toHaveText(LIVE, { timeout: 15_000 });
    await expect.poll(async () => (await liveSyncStreams(page)).notClosed).toBe(1);
    expect((await liveSyncStreams(page)).open).toBe(1);
    // New stream must also advertise observable liveness, proving the server
    // and client contract continues after replacement.
    await expect.poll(() => page.evaluate(
      () => window.__liveSync!.sources[1].__pulses,
    )).toBeGreaterThanOrEqual(1);
    console.log("RUN_LIVE_STATUS_RECOVERY", JSON.stringify({
      scenario: "open-but-silent",
      recoveryMs: Date.now() - silencedAt,
      ...await liveSyncStreams(page),
      evidence: `Playwright ${browserName} (phone viewport); not a physical device`,
    }));
  } finally {
    await context.close();
  }
});
