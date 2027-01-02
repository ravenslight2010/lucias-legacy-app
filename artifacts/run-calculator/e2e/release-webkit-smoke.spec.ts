/**
 * Minimum cross-browser release contract for WebKit.
 *
 * This lane intentionally covers only the highest-risk operational boundaries:
 * authentication, a current-run lifecycle, one failed sync pull followed by
 * reconnect recovery, and a manager's authoritative report preview.
 */

import { localDay } from "./localDay";
import { expect, test, type Page, type Request } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { Client } from "pg";
import {
  AuthorizedBrowserFixtures,
  cleanupTestUsers,
  requireIsolatedTestDatabase,
  uniqueTestId,
  DEFAULT_MANAGER_CAPABILITIES,
} from "./isolation";
import { dismissOnboardingIfPresent, signUpAndHandleOnboarding } from "./onboarding";
import { cancelledDocumentMessage } from "./breakPlanningEvidence";
import { isBackgroundWebKitNetworkDiagnostic } from "./qc-date-code-browser-diagnostics.mjs";
import { observeWebKitUnloadTelemetry } from "./webkit-unload-diagnostics";
import {
  isWebKitResizeObserverLoopNotification,
  observeWebKitResizeEvidence,
} from "./webkit-resize-observer-evidence";
import { observeWebKitExitReads } from "./webkit-exit-reads";

// The canonical sync fixtures and route-based recovery checks require live
// network responses. Service-worker behavior has its own dedicated PWA lane.
test.use({ serviceWorkers: "block" });

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const API_BASE =
  process.env.PLAYWRIGHT_API_BASE_URL
  ?? process.env.PLAYWRIGHT_BASE_URL
  ?? `https://${process.env.REPLIT_DEV_DOMAIN}`;
const testUsernames = new Set<string>();
const runtimeErrors = new WeakMap<Page, string[]>();
const backgroundNetworkDiagnostics = new WeakMap<Page, string[]>();
const resizeObserverEvidence = new WeakMap<Page, string[]>();
const resizeObserverLoopWarningCounts = new WeakMap<Page, number>();
const offlineNetworkCapture = new WeakMap<Page, {
  active: boolean;
  recentOfflineUntilMs: number;
  candidates: Map<string, number>;
  inFlight: Set<Request>;
}>();
const OFFLINE_BACKGROUND_READS = new Set([
  "/api/applicator-batch-evidence",
  "/api/factory-data/operational",
  "/api/master-data/bootstrap",
]);
const exitReadEvidence = new WeakMap<Page, Awaited<ReturnType<typeof observeWebKitExitReads>>>();
let authorizedFixtures: AuthorizedBrowserFixtures | undefined;

function changeOfflineCapture(page: Page, active: boolean): void {
  const capture = offlineNetworkCapture.get(page);
  if (!capture) throw new Error("WebKit offline diagnostic capture was not initialized");
  capture.active = active;
  if (!active) {
    // WebKit can report an access-control diagnostic shortly after the
    // intentional offline transition, sometimes without a matching request
    // event. Keep this exact-read window brief and scoped to this fixture.
    capture.recentOfflineUntilMs = Date.now() + 2_000;
    return;
  }
  capture.recentOfflineUntilMs = 0;
  const pageOrigin = new URL(page.url()).origin;
  for (const request of capture.inFlight) {
    const url = new URL(request.url());
    if (
      request.method() === "GET"
      && url.origin === pageOrigin
      && OFFLINE_BACKGROUND_READS.has(url.pathname)
    ) {
      capture.candidates.set(url.pathname, (capture.candidates.get(url.pathname) ?? 0) + 1);
    }
  }
}

function consumeOfflineBackgroundDiagnostic(
  page: Page,
  error: Error,
  browserName: string,
): string | null {
  if (!isBackgroundWebKitNetworkDiagnostic(error, browserName, [...OFFLINE_BACKGROUND_READS])) {
    return null;
  }
  const suffix = " due to access control checks.";
  const protocol = error.name.slice("Fetch API cannot load ".length);
  try {
    const url = new URL(`${protocol}:/${error.message.slice(0, -suffix.length)}`);
    const capture = offlineNetworkCapture.get(page);
    const pageOrigin = new URL(page.url()).origin;
    const remaining = capture?.candidates.get(url.pathname) ?? 0;
    const withinOfflineWindow = capture?.active
      || Date.now() <= (capture?.recentOfflineUntilMs ?? 0);
    if (url.origin !== pageOrigin || !withinOfflineWindow) return null;
    if (remaining === 1) capture?.candidates.delete(url.pathname);
    else if (remaining > 1) capture?.candidates.set(url.pathname, remaining - 1);
    return url.pathname;
  } catch {
    return null;
  }
}

// The shared fixture in the earlier transfer failed journeys on uncaught
// exceptions. Apply the same rule to these real legacy browser contracts.
test.beforeEach(async ({ page, browserName }, testInfo) => {
  const errors: string[] = [];
  const diagnostics: string[] = [];
  const inFlight = new Set<Request>();
  const capture = {
    active: false,
    recentOfflineUntilMs: 0,
    candidates: new Map<string, number>(),
    inFlight,
  };
  offlineNetworkCapture.set(page, capture);
  const navigationPaths = new Set<string>();
  const successfulOrigins = new Set<string>();
  let consumeUnloadDiagnostic: (error: Error) => string | null = () => null;
  const exitReads = await observeWebKitExitReads(page, browserName, errors);
  exitReadEvidence.set(page, exitReads);
  runtimeErrors.set(page, errors);
  backgroundNetworkDiagnostics.set(page, diagnostics);
  page.on("request", (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
      navigationPaths.clear();
      for (const pending of inFlight) navigationPaths.add(new URL(pending.url()).pathname);
    }
    const requestPath = new URL(request.url()).pathname;
    const requestOrigin = new URL(request.url()).origin;
    if (requestPath.startsWith("/api/")) inFlight.add(request);
    if (
      capture.active
      && request.method() === "GET"
      && requestOrigin === new URL(page.url()).origin
      && OFFLINE_BACKGROUND_READS.has(requestPath)
    ) {
      capture.candidates.set(requestPath, (capture.candidates.get(requestPath) ?? 0) + 1);
    }
  });
  page.on("requestfinished", (request) => inFlight.delete(request));
  page.on("requestfailed", (request) => inFlight.delete(request));
  page.on("response", (response) => {
    if (response.ok()) successfulOrigins.add(new URL(response.url()).origin);
  });
  page.on("pageerror", (error) => {
    const text = `${error.name}: ${error.message}`;
    if (
      browserName === "webkit" &&
      testInfo.project.name === "phone-webkit" &&
      testInfo.title === "manager can preview an authoritative operational report" &&
      isWebKitResizeObserverLoopNotification(error) &&
      (resizeObserverLoopWarningCounts.get(page) ?? 0) === 0
    ) {
      // This one native WebKit layout notification is recorded separately.
      // Every other browser exception, and any repeated loop warning, remains
      // fatal; the report journey still verifies its authoritative response
      // and rendered contents below.
      resizeObserverLoopWarningCounts.set(page, 1);
      resizeObserverEvidence.get(page)?.push(JSON.stringify({
        kind: "single-phone-webkit-layout-notification",
        name: error.name,
        message: error.message,
      }));
      return;
    }
    const unloadPath = consumeUnloadDiagnostic(error);
    if (unloadPath) {
      diagnostics.push(`recorded unload telemetry diagnostic: ${unloadPath}`);
      return;
    }
    // Only classify a known old-document path that was actually in flight at
    // navigation, on an origin with successful responses. Uncorrelated online
    // failures and real exceptions still fail, and lifecycle/save assertions
    // independently verify their canonical responses.
    const cancelledPath = cancelledDocumentMessage({
      webkit: browserName === "webkit",
      text,
      successfulOrigins,
      navigationPaths,
      duringReload: false,
    });
    if (cancelledPath) {
      navigationPaths.delete(cancelledPath);
      diagnostics.push(`cancelled old-document diagnostic: ${cancelledPath}`);
    }
    else {
      const offlinePath = consumeOfflineBackgroundDiagnostic(page, error, browserName);
      if (offlinePath) {
        diagnostics.push(`offline background read: ${offlinePath}`);
        return;
      }
    }
    if (!cancelledPath && !exitReads.recordIfCandidate(error)) errors.push(text);
  });
  consumeUnloadDiagnostic = await observeWebKitUnloadTelemetry(page, browserName, successfulOrigins);
  if (browserName === "webkit" && testInfo.title === "manager can preview an authoritative operational report") {
    resizeObserverEvidence.set(page, await observeWebKitResizeEvidence(page));
  }
});

test.afterEach(async ({ page }, testInfo) => {
  const diagnostics = backgroundNetworkDiagnostics.get(page) ?? [];
  const exitReads = exitReadEvidence.get(page);
  diagnostics.push(...(exitReads?.consumeConfirmed() ?? []).map((path) => `confirmed exiting-document read: ${path}`));
  if (exitReads) {
    await testInfo.attach("webkit-exit-read-evidence.json", {
      body: JSON.stringify(exitReads.summary()), contentType: "application/json",
    });
  }
  if (diagnostics.length > 0) {
    await testInfo.attach("webkit-background-network-diagnostics.json", {
      body: JSON.stringify({ diagnostics }),
      contentType: "application/json",
    });
  }
  const resizeEvidence = resizeObserverEvidence.get(page) ?? [];
  if (resizeEvidence.length > 0) {
    await testInfo.attach("webkit-resize-observer-evidence.json", {
      body: JSON.stringify({ evidence: resizeEvidence }),
      contentType: "application/json",
    });
  }
  expect(runtimeErrors.get(page) ?? [], "Uncaught browser exceptions").toEqual([]);
});

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;

  try {
    const screenshot = await page.screenshot({
      animations: "disabled",
      caret: "hide",
      mask: [
        page.locator("input, textarea, select"),
        page.locator(
          [
            "[data-testid*='account' i]",
            "[data-testid*='user' i]",
            "[aria-label*='account' i]",
            "[aria-label*='user' i]",
          ].join(", "),
        ),
      ],
      maskColor: "#000000",
      timeout: 3_000,
    });
    await testInfo.attach("masked-failure-screenshot", {
      body: screenshot,
      contentType: "image/png",
    });
  } catch {
    // A broken or closed page must not hide the original journey failure.
  }
});

function today(): string {
  return localDay();
}

async function signUp(page: Page, username: string): Promise<void> {
  if (!SIGNUP_CODE) {
    throw new Error("STAFF_SIGNUP_CODE must be configured for the WebKit release smoke.");
  }
  await signUpAndHandleOnboarding(page, username, PASSWORD, {
    signupCode: SIGNUP_CODE,
    onboarding: { visibilityTimeout: 5_000 },
  });
  await dismissOnboardingIfPresent(page);
}

async function promoteToManager(username: string): Promise<void> {
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("promote WebKit report fixture"),
  });
  try {
    await db.connect();
    await db.query(
      "UPDATE roles SET capabilities = $1::jsonb, updated_at = NOW() WHERE name = 'manager'",
      [JSON.stringify(DEFAULT_MANAGER_CAPABILITIES)],
    );
    const user = await db.query<{ id: string }>(
      "SELECT id FROM users WHERE username = $1",
      [username],
    );
    expect(user.rows).toHaveLength(1);
    await db.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'manager')
       ON CONFLICT (user_id) DO UPDATE SET role = 'manager', updated_at = NOW()`,
      [user.rows[0].id],
    );
  } finally {
    await db.end().catch(() => {});
  }
}

async function seedPendingRun(page: Page): Promise<string> {
  const runId = uniqueTestId("webkit_run");
  const seedStamp = Date.now();
  const date = today();
  const appUrl = page.url();
  const context = page.context();
  const authCookie = (await context.cookies(appUrl))
    .find((cookie) => cookie.name === "rc_auth");
  if (!authCookie) {
    throw new Error("WebKit canonical run fixture requires an authenticated session.");
  }
  // The mounted app can still have allow-listed background reads in flight.
  // Record those before going offline and navigating away so WebKit's delayed
  // rejection is attributed to the fixture's deliberate old-document teardown.
  changeOfflineCapture(page, true);
  await context.setOffline(true);
  try {
    await page.evaluate(() => {
      for (const key of Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))) {
        if (key?.startsWith("run-calc")) localStorage.removeItem(key);
      }
    });
    // Drop the mounted app's in-memory provisional state before writing the
    // canonical fixture through the versioned sync endpoint.
    await page.goto("about:blank");
    if (!authorizedFixtures) {
      throw new Error("WebKit canonical run fixture lifecycle was not initialized.");
    }
    await authorizedFixtures.seedTodaySync({
      token: authCookie.value,
      senderId: `fixture:${runId}`,
      date,
      payload: {
        dayState: {
          runs: [{
            id: runId,
            brand: "WebKit",
            flavor: "Release Smoke",
            seeded: false,
            metaUpdatedAt: seedStamp,
          }],
          currentIndex: 0,
          currentRunId: runId,
          date,
          resetAt: 0,
        },
        runValues: {
          [runId]: {
            casesNeeded: 30,
            pizzasPerCase: 12,
          },
        },
        runValuesUpdatedAt: { [runId]: seedStamp },
        syncVersion: 1,
        completeness: "complete",
      },
    });
    await context.setOffline(false);
    const readbackUrl = new URL("/api/sync/today", appUrl);
    readbackUrl.searchParams.set("today", date);
    const readback = await page.request.get(readbackUrl.toString(), {
      headers: { Cookie: `rc_auth=${authCookie.value}` },
    });
    if (!readback.ok()) {
      throw new Error(
        `WebKit canonical run fixture readback failed with HTTP ${readback.status()}.`,
      );
    }
    const readbackBody = await readback.json() as {
      dayState?: { runs?: Array<{ id?: unknown }> };
    };
    const persistedRunId = readbackBody.dayState?.runs?.[0]?.id;
    if (persistedRunId !== runId) {
      throw new Error(
        `WebKit canonical run fixture readback mismatch: expected ${runId}, received ${String(persistedRunId ?? "missing")}.`,
      );
    }
  } finally {
    await context.setOffline(false);
    changeOfflineCapture(page, false);
  }
  await page.addInitScript(() => {
    if (window.location.origin === "null") return;
    const cleaned = "__e2e_webkit_seed_state_cleared";
    if (window.sessionStorage.getItem(cleaned) === "1") return;
    for (const key of Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))) {
      if (key?.startsWith("run-calc")) localStorage.removeItem(key);
    }
    window.sessionStorage.setItem(cleaned, "1");
  });
  for (let attempt = 0; ; attempt += 1) {
    try {
      await page.goto(appUrl, { waitUntil: "domcontentloaded" });
      break;
    } catch (error) {
      if (
        attempt >= 2 ||
        !String(error).toLowerCase().includes("navigation canceled")
      ) {
        throw error;
      }
      await page.waitForTimeout(250);
    }
  }
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await page.locator('[title^="Transport connected · "]').waitFor({
    state: "visible",
    timeout: 20_000,
  });
  await expect.poll(async () => (await selectedRun(page)).id, { timeout: 20_000 }).toBe(runId);
  await expect(page.getByTestId("input-casesNeeded")).toHaveValue("30");
  return runId;
}

async function selectedRun(page: Page): Promise<{
  id: string;
  pausedAt?: number;
  stoppages?: Array<{ type?: string }>;
}> {
  return page.evaluate(() => {
    const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as {
      runs?: Array<{ id: string; pausedAt?: number; stoppages?: Array<{ type?: string }> }>;
      currentIndex?: number;
    };
    const run = day.runs?.[day.currentIndex ?? 0];
    if (!run) throw new Error("WebKit smoke selected run disappeared");
    return run;
  });
}

test.beforeAll(async ({ playwright }) => {
  requireIsolatedTestDatabase("WebKit release smoke");
  authorizedFixtures = await AuthorizedBrowserFixtures.create(
    playwright,
    API_BASE,
    SIGNUP_CODE,
  );
});

test.beforeEach(async () => {
  if (!authorizedFixtures) {
    throw new Error("WebKit browser fixtures were not initialized.");
  }
  await authorizedFixtures.removeTodaySync([today()]);
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("WebKit release smoke reset"),
  });
  try {
    await db.connect();
    await db.query("DELETE FROM completed_run_history WHERE date = $1", [today()]);
  } finally {
    await db.end().catch(() => {});
  }
});

test.afterAll(async () => {
  try {
    await authorizedFixtures?.cleanup({ syncDates: [today()] });
  } finally {
    if (process.env.DATABASE_URL) {
      const db = new Client({ connectionString: process.env.DATABASE_URL });
      try {
        await db.connect();
        await cleanupTestUsers(db, testUsernames);
        await db.query("DELETE FROM completed_run_history WHERE date = $1", [today()]);
      } finally {
        await db.end().catch(() => {});
      }
    }
  }
});

test("authenticates and preserves current-run start, pause, resume, and reload", async ({ page }) => {
  const username = uniqueTestId("e2e_webkit_lifecycle");
  testUsernames.add(username);
  await signUp(page, username);
  const runId = await seedPendingRun(page);

  await expect(page.getByTestId("button-start-run")).toBeVisible();
  await page.getByTestId("button-start-run").click();
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await expect.poll(async () => (await selectedRun(page)).id).toBe(runId);

  await page.getByRole("button", { name: /pause run/i }).click();
  const stopTunnelNo = page.getByTestId("pause-stop-tunnel-no");
  if (await stopTunnelNo.isVisible().catch(() => false)) {
    // WebKit can remount the optional confirmation while the pause write is
    // acknowledged. If it disappears, the run is already paused.
    await stopTunnelNo.click({ timeout: 2_000 }).catch(() => {});
  }
  await expect(page.getByTestId("resume-run")).toBeVisible();
  await expect.poll(async () => (await selectedRun(page)).pausedAt).toBeTruthy();

  await page.getByTestId("resume-run").click();
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await expect.poll(async () => (await selectedRun(page)).pausedAt).toBeUndefined();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await expect.poll(async () => (await selectedRun(page)).id).toBe(runId);
});

test("recovers a failed sync pull after the browser reconnects", async ({ page }) => {
  const username = uniqueTestId("e2e_webkit_sync");
  testUsernames.add(username);
  await signUp(page, username);
  await seedPendingRun(page);
  await page.getByTestId("tab-run").click();

  let failedPull = false;
  let failedPullResolve!: () => void;
  const failedPullObserved = new Promise<void>((resolve) => {
    failedPullResolve = resolve;
  });
  await page.route("**/api/sync/today?*", async (route) => {
    if (route.request().method() === "GET" && !failedPull) {
      failedPull = true;
      failedPullResolve();
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await failedPullObserved;
  await page.unroute("**/api/sync/today?*");
  const recoveredPull = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      response.url().includes("/api/sync/today"),
  );
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await recoveredPull;
  await expect(page.locator('[title^="Transport connected · "]')).toBeVisible();
  expect(failedPull).toBe(true);
});

test("manager can preview an authoritative operational report", async ({ page }) => {
  const username = uniqueTestId("e2e_webkit_report");
  testUsernames.add(username);
  await signUp(page, username);
  const runId = await seedPendingRun(page);
  await promoteToManager(username);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });

  const operationalView = await page.request.get(
    `/api/reports/operational-view?date=${today()}&runId=${encodeURIComponent(runId)}`,
  );
  expect(
    operationalView.status(),
    `Operational view fixture returned ${operationalView.status()}: ${(await operationalView.text()).slice(0, 2_000)}`,
  ).toBe(200);

  // Cover native keyboard selection as well as the pointer path below. The
  // destination must mount after the floating menu relinquishes layout/focus.
  await page.getByTitle("More").focus();
  await page.keyboard.press("Enter");
  const summaryItem = page.getByRole("menuitem", { name: "Summary", exact: true });
  await expect(summaryItem).toBeVisible();
  for (let index = 0; index < 20; index++) {
    if (await summaryItem.evaluate((element) => element === document.activeElement)) break;
    await page.keyboard.press("ArrowDown");
  }
  await expect(summaryItem).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(summaryItem).toBeHidden();
  await expect(page.getByTestId("summary-tools-header")).toBeVisible();
  await page.getByTestId("tab-run").click();
  await page.getByTitle("More").click();
  await page.getByRole("menuitem", { name: "Summary", exact: true }).click();
  await expect(page.getByTestId("summary-tools-header")).toBeVisible();
  const reportToggle = page.getByTestId("summary-report-toggle");
  await expect(reportToggle).toBeVisible();
  await expect(reportToggle).toHaveAttribute("aria-expanded", "false");
  // Put the disclosure clear of the fixed station bar before tapping it. On
  // WebKit, the button can count as visible while its center remains under
  // that overlay after the Summary tab change.
  await reportToggle.evaluate((element) =>
    element.scrollIntoView({ block: "center", inline: "nearest" }),
  );
  await reportToggle.click({ position: { x: 24, y: 18 } });
  await expect(reportToggle).toHaveAttribute("aria-expanded", "true");
  const report = page.getByTestId("operational-report");
  await expect(report).toBeVisible();

  const response = page.waitForResponse(
    (candidate) =>
      candidate.url().endsWith("/api/reports/operational") &&
      candidate.request().method() === "POST",
  );
  await report.getByRole("button", { name: "Preview report", exact: true }).click();
  const reportResponse = await response;
  const reportBody = await reportResponse.text();
  expect(
    reportResponse.status(),
    `Operational report preview returned ${reportResponse.status()}: ${reportBody.slice(0, 2_000)}`,
  ).toBe(200);
  await expect(report.getByText("CONFIRMED CANONICAL REPORT", { exact: true })).toBeVisible();
  await expect(report.getByText("Report ready. Statistics are authoritative and deterministic.", { exact: true })).toBeVisible();
});

test("earlier transfer: station workspaces fit six widths and expose named controls", async ({ page }) => {
  test.setTimeout(180_000); // 36 authenticated station/viewport combinations.
  const username = uniqueTestId("e2e_transfer_widths");
  testUsernames.add(username);
  await signUp(page, username);
  await seedPendingRun(page);
  await promoteToManager(username);
  await page.reload({ waitUntil: "domcontentloaded" });

  for (const width of [320, 360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    for (const station of ["run", "dough", "sauce", "frontline", "packaging", "warehouse"]) {
      await test.step(`${station} at ${width}px`, async () => {
        const tab = page.getByTestId(`tab-${station}`);
        await tab.click();
        await expect(tab).toHaveAttribute("data-state", "active");
        await expect(page.locator('[role="tabpanel"][data-state="active"]')).toBeVisible();
        const dimensions = await page.evaluate(() => ({
          viewport: innerWidth,
          document: document.documentElement.scrollWidth,
        }));
        expect(dimensions.document, `${station} at ${width}px`).toBeLessThanOrEqual(dimensions.viewport + 1);
        // Use computed accessibility semantics instead of guessing names from
        // textContent; native inputs and multi-ID labels need real name rules.
        const result = await new AxeBuilder({ page })
          .withRules(["button-name", "label", "select-name"])
          .analyze();
        expect(result.violations.map((violation) => ({
          id: violation.id, targets: violation.nodes.map((node) => node.target),
        })), `${station} at ${width}px`).toEqual([]);
      });
    }
  }
});

test("earlier transfer: settings keyboard containment restores focus after Escape", async ({ page }) => {
  const username = uniqueTestId("e2e_transfer_keyboard");
  testUsernames.add(username);
  await signUp(page, username);
  await seedPendingRun(page);
  await promoteToManager(username);
  await page.reload({ waitUntil: "domcontentloaded" });
  const bootstrapStatus = await page.evaluate(async () => {
    const response = await fetch("/api/master-data/bootstrap");
    await response.json();
    return response.status;
  });
  expect(bootstrapStatus).toBe(200);
  // Manager attention counts legitimately extend this button's accessible name.
  const opener = page.getByRole("button", { name: /^More(?: —|$)/ });
  await opener.click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Manage Lists & Settings" });
  await expect(dialog).toBeVisible();
  const controls = dialog.locator("button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex='0']")
    .filter({ visible: true });
  expect(await controls.count()).toBeGreaterThan(0);
  await controls.last().focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await controls.first().focus();
  await page.keyboard.press("Shift+Tab");
  await expect.poll(() => dialog.evaluate((node) => node.contains(document.activeElement))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test("earlier transfer: reconnect adopts peer values without stale autosave overwrite", async ({ page, context }) => {
  const username = uniqueTestId("e2e_transfer_peer");
  testUsernames.add(username);
  await signUp(page, username);
  const runId = await seedPendingRun(page);
  const appUrl = page.url();
  const cookie = (await context.cookies(appUrl)).find((value) => value.name === "rc_auth");
  expect(cookie).toBeTruthy();
  changeOfflineCapture(page, true);
  await context.setOffline(true);
  const stamp = Date.now() + 1000;
  try {
    if (!authorizedFixtures || !cookie) throw new Error("Transfer fixture was not initialized");
    await authorizedFixtures.seedTodaySync({
      token: cookie.value, senderId: `peer:${runId}`, date: today(),
      payload: {
        dayState: {
          runs: [{ id: runId, brand: "WebKit", flavor: "Release Smoke", seeded: false, metaUpdatedAt: stamp }],
          currentIndex: 0, currentRunId: runId, date: today(), resetAt: 0,
        },
        runValues: { [runId]: { casesNeeded: 47, pizzasPerCase: 12 } },
        runValuesUpdatedAt: { [runId]: stamp },
        syncVersion: 1, completeness: "complete",
      },
    });
  } finally {
    await context.setOffline(false);
    changeOfflineCapture(page, false);
  }
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByTestId("input-casesNeeded")).toHaveValue("47", { timeout: 25_000 });
  await expect(page.locator('[title^="Transport connected · "]')).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByTestId("input-casesNeeded")).toHaveValue("47");
  await expect.poll(async () => (await selectedRun(page)).id).toBe(runId);
});
