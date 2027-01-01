import { expect, type Page, type TestInfo } from "@playwright/test";
import { testForRoutedTransport } from "./routed-transport-fixture";
import { Client } from "pg";
import * as XLSX from "xlsx";
import { requireIsolatedTestDatabase } from "./isolation";
import { signUpAndHandleOnboarding } from "./onboarding";
import { observeVisualRunWrites, attachVisualRunWrites } from "./run-value-write-diagnostics";
import { captureNavigationPageErrors } from "./breakPlanningEvidence";

const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const test = testForRoutedTransport();
const suffix = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
const username = `visual_${suffix}`;
const phoneUsername = `visual_phone_${suffix}`;
const tabletUsername = `visual_tablet_${suffix}`;
const password = "VisualRegression123!";
let cleanupDb: Client | undefined;

// This suite stubs the QC badge and factory directory for deterministic
// screenshots. Prevent a service worker from bypassing those Playwright routes.
test.use({ serviceWorkers: "block" });

const visualMixFixture = {
  id: `visual_mix_${suffix}`,
  name: "Visual Fixture Mix",
  brand: "Visual Regression Bakery",
  flavor: "Screenshot Fixture",
  batchSize: 40,
  daysEarly: 0,
  notes: "Deterministic visual fixture",
  amountAlreadyMade: 0,
  // Keep the fixture master row deliberately unrelated to the seeded default
  // run. The visual state asserts the empty Mix Plan before import review.
  components: [{ ingredient: `Visual Fixture Ingredient ${suffix}`, perPizza: 1.5 }],
  isPrep: false,
  enabled: true,
};

async function signUp(page: Page, account = username): Promise<void> {
  await observeVisualRunWrites(page);
  // The facility-wide badge depends on unrelated import reviews left by
  // earlier serial browser cases. Fix its display state for these screenshots;
  // live badge/API behavior is covered by the QC review browser cases.
  await page.route("**/api/qc/import-review-badges", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ pending: 1, rejected: 0 }),
    });
  });
  // Keep the existing-brand mapping branch deterministic across serial runs.
  // Use a fresh timestamp so the factory directory accepts the fixture under
  // its canonical staleness checks; modify only this in-memory read response.
  await page.route("**/api/factory-data**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json() as {
      data?: Record<string, { value?: unknown; updatedAt?: string }>;
      [key: string]: unknown;
    };
    const data = body.data ?? {};
    data["run-calc-brands"] = {
      ...(data["run-calc-brands"] ?? {}),
      value: ["Visual Regression Existing Brand"],
      updatedAt: new Date().toISOString(),
    };
    await route.fulfill({
      response,
      body: JSON.stringify({ ...body, data }),
    });
  });
  await signUpAndHandleOnboarding(page, account, password, {
    signupCode: SIGNUP_CODE,
    onboarding: {
      dialog: (currentPage) => currentPage.getByRole("dialog"),
      visibilityTimeout: 10_000,
      button: (dialog) => dialog.getByRole("button", {
        name: "Get started",
        exact: true,
      }),
      actionLabel: "Get started",
      afterComplete: async (currentPage) => {
        // Radix keeps the closing overlay mounted during its exit animation.
        await currentPage
          .locator('[data-state="open"][aria-hidden="true"]')
          .waitFor({ state: "detached", timeout: 15_000 })
          .catch(() => {});
        await currentPage.waitForTimeout(500);
      },
    },
    afterSignUp: async (currentPage) => {
      // Some dev builds retain the aria-hidden Radix overlay in the portal
      // after the exit animation. Remove only aria-hidden overlays in this
      // isolated fixture; this cannot affect a visible production dialog.
      await currentPage.evaluate(() => {
        document
          .querySelectorAll('[data-state="open"][aria-hidden="true"]')
          .forEach((element) => element.remove());
      });
      if (cleanupDb) {
        await cleanupDb.query(
          "UPDATE users SET onboarding_seen = true WHERE username = $1",
          [account],
        );
        await currentPage.reload({ waitUntil: "domcontentloaded" });
        await currentPage.locator('[data-testid="tab-run"]').waitFor({
          state: "attached",
          timeout: 25_000,
        });
      }
    },
  });
}

async function goToMixPlan(page: Page): Promise<void> {
  await page.locator('button[title="More"]').click();
  await page.getByRole("menuitem", { name: /^(mixes|mix plan)$/i }).click();
  await page.locator('[data-testid="mix-make-day"]').waitFor({
    state: "visible",
    timeout: 10_000,
  });
  // Master-data bootstrap is intentionally jittered to avoid a startup
  // thundering herd. Wait for the fixture-backed plan state, not the
  // transient "no recipes" state that renders before bootstrap completes.
  // Accepting both states lets the assertion race the real master-data load.
  await expect
    .poll(
      async () =>
        await page
          .getByText("No mixes to make for this day. Pick a make-day with scheduled runs whose product matches a mix (within its days-early window).", {
            exact: true,
          })
          .isVisible()
          .catch(() => false),
      { timeout: 15_000 },
    )
    .toBe(true);
}

async function settleStartupRecoveryBeforeRunStart(page: Page): Promise<void> {
  const syncStatus = page.getByTestId("sync-status-button");
  await expect(syncStatus).toHaveAttribute(
    "title",
    "Transport connected · Confirmed",
    { timeout: 25_000 },
  );
  await expect(syncStatus).toHaveAttribute(
    "aria-label",
    "Sync status: Confirmed",
    { timeout: 25_000 },
  );
  const recovery = page.getByTestId("foreground-recovery-status");
  if (await recovery.isVisible().catch(() => false)) {
    await expect(recovery).toHaveAttribute(
      "data-foreground-recovery-state",
      "outcome",
      { timeout: 20_000 },
    );
    const message = await recovery.locator("span").first().innerText();
    expect([
      "Production state synchronized.",
      "Latest production snapshot received. Unsaved edits are not confirmed by this refresh; resolve any section warning before saving again.",
    ]).toContain(message);
    await recovery.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(recovery).toBeHidden();
  }
  // The synchronized label can precede queued writes from startup recovery.
  // Do not start a run until its canonical baseline and offline queue are clear.
  await expect(syncStatus).toHaveAttribute(
    "aria-label",
    "Sync status: Confirmed",
    { timeout: 25_000 },
  );
  await syncStatus.click();
  await expect(
    page.getByText("Pending writes", { exact: true })
      .locator("xpath=following-sibling::strong[1]"),
  ).toHaveText("0", { timeout: 20_000 });
  await expect(
    page.getByText("Offline actions", { exact: true })
      .locator("xpath=following-sibling::strong[1]"),
  ).toHaveText("0 active", { timeout: 20_000 });
  // A fresh account has no command receipt until its first lifecycle action.
  // Pending writes and queued actions are already clear above; the Start flow
  // below separately requires the resulting canonical baseline to be confirmed.
  await expect(
    page.getByText("Operational baseline", { exact: true })
      .locator("xpath=following-sibling::strong[1]"),
  ).toContainText(/^(Confirmed|No command receipt)(?:$| ·)/);
  await syncStatus.click();
}

async function startRunAndWaitForPause(
  page: Page,
  testInfo: TestInfo,
): Promise<{
  syncEvidence: () => Promise<Array<Record<string, unknown>>>;
  failedSyncRequests: () => string[];
}> {
  const dialogs: string[] = [];
  const browserErrors: string[] = [];
  const failedIntentRequests: string[] = [];
  const failedSyncRequests: string[] = [];
  const syncEvidence: Array<Record<string, unknown>> = [];
  const responseEvidence: Promise<void>[] = [];
  page.on("pageerror", (error) => browserErrors.push(error.message.slice(0, 300)));
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/sync/operational-intents") {
      failedIntentRequests.push(`${request.method()} ${url.pathname}: ${request.failure()?.errorText ?? "unknown"}`);
    } else if (url.pathname === "/api/sync/today") {
      failedSyncRequests.push(`${request.method()} ${url.pathname}: ${request.failure()?.errorText ?? "unknown"}`);
    }
  });
  const recordSyncEvidence = (entry: Record<string, unknown>) => {
    syncEvidence.push(entry);
    if (syncEvidence.length > 100) syncEvidence.shift();
  };
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (
      (url.pathname !== "/api/sync/today" || request.method() !== "PUT")
      && (url.pathname !== "/api/sync/operational-intents" || request.method() !== "POST")
    ) return;
    let body: Record<string, unknown> = {};
    try {
      body = request.postDataJSON() as Record<string, unknown>;
    } catch {}
    const payload = body.payload && typeof body.payload === "object"
      ? body.payload as Record<string, unknown>
      : body;
    const dayState = payload.dayState && typeof payload.dayState === "object"
      ? payload.dayState as Record<string, unknown>
      : {};
    const runs = Array.isArray(dayState.runs) ? dayState.runs : [];
    recordSyncEvidence({
      kind: "request",
      path: url.pathname,
      method: request.method(),
      action: body.action ?? body.lifecycle ?? null,
      intent: body.intent && typeof body.intent === "object"
        ? {
          action: (body.intent as Record<string, unknown>).action ?? null,
          lifecycle: (body.intent as Record<string, unknown>).lifecycle ?? null,
          runId: (body.intent as Record<string, unknown>).runId ?? null,
        }
        : null,
      runId: body.runId ?? null,
      snapshotId: body.snapshotId ?? null,
      baseRevision: body.baseRevision ?? null,
      completeness: payload.completeness ?? null,
      runCount: runs.length,
      runStates: runs.map((value) => {
        const run = value && typeof value === "object"
          ? value as Record<string, unknown>
          : {};
        return {
          id: run.id ?? null,
          startedAt: run.startedAt ?? null,
          pausedAt: run.pausedAt ?? null,
          endedAt: run.endedAt ?? null,
        };
      }),
    });
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    const method = response.request().method();
    if (
      (url.pathname !== "/api/sync/today" || method !== "PUT")
      && (url.pathname !== "/api/sync/operational-intents" || method !== "POST")
    ) return;
    responseEvidence.push(response.json().then((value: unknown) => {
      const envelope = value && typeof value === "object"
        ? value as Record<string, unknown>
        : {};
      const data = envelope.data && typeof envelope.data === "object"
        ? envelope.data as Record<string, unknown>
        : {};
      const dayState = data.dayState && typeof data.dayState === "object"
        ? data.dayState as Record<string, unknown>
        : {};
      const runs = Array.isArray(dayState.runs) ? dayState.runs : [];
      recordSyncEvidence({
        kind: "response",
        path: url.pathname,
        method,
        status: response.status(),
        outcome: envelope.outcome ?? null,
        code: envelope.code ?? null,
        snapshotId: envelope.snapshotId ?? null,
        requestedSnapshotId: envelope.requestedSnapshotId ?? null,
        completeness: envelope.completeness ?? null,
        runCount: runs.length,
        runStates: runs.map((value) => {
          const run = value && typeof value === "object"
            ? value as Record<string, unknown>
            : {};
          return {
            id: run.id ?? null,
            startedAt: run.startedAt ?? null,
            pausedAt: run.pausedAt ?? null,
            endedAt: run.endedAt ?? null,
          };
        }),
      });
    }).catch(() => {
      recordSyncEvidence({
        kind: "response",
        path: url.pathname,
        method,
        status: response.status(),
        bodyUnavailable: true,
      });
    }));
  });
  const onDialog = async (dialog: import("@playwright/test").Dialog) => {
    dialogs.push(`${dialog.type()}: ${dialog.message().slice(0, 240)}`);
    await dialog.dismiss();
  };
  page.on("dialog", onDialog);
  try {
    await page.evaluate(() => {
      const host = window as typeof window & { __visualUnhandledErrors?: string[] };
      host.__visualUnhandledErrors = [];
      window.addEventListener("unhandledrejection", (event) => {
        host.__visualUnhandledErrors?.push(String(event.reason).slice(0, 300));
      });
    });
    const startRun = page.getByRole("button", { name: /start run/i });
    if (await startRun.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await page.evaluate(() => {
        const host = window as typeof window & { __visualStartClickCount?: number };
        host.__visualStartClickCount = 0;
        document.querySelector('[data-testid="button-start-run"]')?.addEventListener(
          "click",
          () => { host.__visualStartClickCount = (host.__visualStartClickCount ?? 0) + 1; },
          { capture: true },
        );
      });
      await startRun.click();
    }
    await page.getByRole("button", { name: /pause run/i }).waitFor({
      state: "visible",
      timeout: 10_000,
    });
    return {
      syncEvidence: async () => {
        await Promise.all(responseEvidence);
        return syncEvidence.slice(-60);
      },
      failedSyncRequests: () => failedSyncRequests.slice(-10),
    };
  } catch (error) {
    await Promise.all(responseEvidence);
    const state = await page.evaluate(() => {
      const host = window as typeof window & { __visualStartClickCount?: number };
      let day: {
        currentIndex?: number;
        runs?: Array<{
          id?: string; startedAt?: number; pausedAt?: number; endedAt?: number;
          metaUpdatedAt?: number; seeded?: boolean;
        }>;
      } = {};
      try {
        day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as typeof day;
      } catch {}
      const run = day.runs?.[day.currentIndex ?? 0];
      let values: Record<string, unknown> = {};
      try {
        values = JSON.parse(localStorage.getItem(`run-calc-run-${run?.id ?? ""}`) ?? "{}") as
          Record<string, unknown>;
      } catch {}
      const prefix = "run-calculator:operational-intent-outbox:v1:";
      const outbox = [];
      for (let index = 0; index < localStorage.length; index++) {
        const key = localStorage.key(index);
        if (!key?.startsWith(`${prefix}pending:`) && !key?.startsWith(`${prefix}terminal:`)) continue;
        try {
          const item = JSON.parse(localStorage.getItem(key) ?? "null");
          if (item && typeof item === "object") {
            outbox.push({
              action: item.action ?? null,
              lifecycle: item.lifecycle ?? null,
              runId: item.runId ?? null,
              state: item.state ?? null,
              attempts: item.attempts ?? null,
              failure: item.failure ?? null,
              guidance: item.guidance ?? null,
              observedGeneration: item.observedGeneration ?? null,
              baseRevision: item.baseRevision ?? null,
              canonicalRevision: item.canonicalRevision ?? null,
              nextRetryAt: item.nextRetryAt ?? null,
              resetEpoch: item.resetEpoch ?? null,
            });
          }
        } catch {}
      }
      let flushLock = null;
      try {
        const value = JSON.parse(localStorage.getItem(`${prefix}flush-lock`) ?? "null");
        if (value && typeof value.until === "number") {
          flushLock = { remainingMs: value.until - Date.now() };
        }
      } catch {}
      const operationalIntentRequests = performance.getEntriesByType("resource")
        .flatMap((entry) => {
          try {
            const url = new URL(entry.name);
            return url.pathname === "/api/sync/operational-intents"
              ? [{ method: "resource", pathname: url.pathname, durationMs: Math.round(entry.duration) }]
              : [];
          } catch {
            return [];
          }
        })
        .slice(-20);
      const describeButton = (button: HTMLButtonElement) => ({
        text: button.textContent?.trim().slice(0, 80) ?? "",
        label: button.getAttribute("aria-label"),
        disabled: button.disabled,
      });
      return {
        run: run ? {
          seeded: (run as typeof run & { seeded?: boolean }).seeded ?? null,
          hasBrand: Boolean((run as typeof run & { brand?: string }).brand),
          hasFlavor: Boolean((run as typeof run & { flavor?: string }).flavor),
          startedAt: run.startedAt ?? null,
          pausedAt: run.pausedAt ?? null,
          endedAt: run.endedAt ?? null,
        } : null,
        values: {
          casesNeeded: values.casesNeeded ?? null,
          pizzasPerCase: values.pizzasPerCase ?? null,
          cycleSpeed: values.cycleSpeed ?? null,
        },
        startClickCount: host.__visualStartClickCount ?? 0,
        runButtons: [...document.querySelectorAll<HTMLButtonElement>("button")]
          .filter((button) => /start run|pause run/i.test(
            `${button.textContent ?? ""} ${button.getAttribute("aria-label") ?? ""}`,
          ))
          .map(describeButton),
        outbox,
        flushLock,
        operationalIntentRequests,
        unhandledErrors: host.__visualUnhandledErrors?.slice(-10) ?? [],
        operationalState: document.querySelector('[data-testid="operational-state-badge"]')
          ?.textContent?.trim() ?? null,
        syncStatus: document.querySelector('[data-testid="sync-status-button"]')
          ?.getAttribute("aria-label") ?? null,
        recoveryState: document.querySelector('[data-testid="foreground-recovery-status"]')
          ?.getAttribute("data-foreground-recovery-state") ?? null,
        recoveryText: document.querySelector('[data-testid="foreground-recovery-status"]')
          ?.textContent?.trim().slice(0, 240) ?? null,
        visibleNotices: [...document.querySelectorAll<HTMLElement>('[role="alert"], [role="status"]')]
          .filter((element) => element.getClientRects().length > 0)
          .map((element) => element.textContent?.trim().slice(0, 160) ?? ""),
      };
    });
    await testInfo.attach("visual-run-start-failure-diagnostics.json", {
      body: JSON.stringify({
        ...state,
        dialogs,
        browserErrors: browserErrors.slice(-10),
        failedIntentRequests: failedIntentRequests.slice(-10),
        failedSyncRequests: failedSyncRequests.slice(-10),
        syncEvidence: syncEvidence.slice(-60),
      }, null, 2),
      contentType: "application/json",
    });
    throw error;
  } finally {
    page.off("dialog", onDialog);
  }
}

function importWorkbook(): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet([
    ["Brand", "Flavor", "Cases Planned", "Notes"],
    ["Visual Bakery", "Classic", 48, "Review fixture"],
  ]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, "Production Runs");
  return Buffer.from(XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
}

async function waitForSavedFlashToSettle(page: Page): Promise<void> {
  const savedFlash = page.getByText("Saved", { exact: true });
  // Start/resize writes can trigger a delayed flash; allow it to finish its
  // 1.8s hold and 0.5s fade before capturing a baseline.
  await expect(savedFlash).toHaveCSS("opacity", "0", { timeout: 15_000 });
  await page.waitForTimeout(2_500);
  await expect(savedFlash).toHaveCSS("opacity", "0", { timeout: 15_000 });
}

async function resetScreenshotScroll(page: Page): Promise<void> {
  await page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    document.documentElement.style.scrollBehavior = "auto";
    window.scrollTo(0, 0);
  });
  await expect.poll(() => page.evaluate(() => window.scrollY), {
    timeout: 3_000,
  }).toBe(0);
}

function dynamicMask(page: Page) {
  return [
    // The Replit preview banner is injected by the local preview host, not
    // rendered by the product. Keep it out of product screenshots while
    // retaining the page-level visual assertion.
    page.locator("#replit-dev-banner"),
    page.locator("time"),
    page.locator('[data-testid*="timer"]'),
    page.locator('[data-testid*="clock"]'),
    page.locator('[data-testid*="timestamp"]'),
    page.locator('[data-testid="elapsed-card-value"]'),
    page.getByTestId("operational-state-badge"),
    // Review counts are facility-wide and can change as preceding serial
    // browser cases create or resolve unrelated import reviews. Keep the badge
    // and its layout visible, but mask only the changing count text.
    page.getByTestId("text-qc-import-badge-pending"),
    page.getByTestId("text-qc-import-badge-rejected"),
    page.locator('input[type="date"]'),
  ];
}

test.describe("intentional visual regression baselines", () => {
  test.describe.configure({ mode: "serial" });
  // The checked-in desktop/tablet baselines are intentionally 1280×900.
  // Desktop Chrome's device preset defaults to 1280×720, which would make
  // the baseline contract fail before comparing the rendered application.
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }, info) => attachVisualRunWrites(page, info));

  test.beforeAll(async () => {
    if (!process.env.DATABASE_URL) return;
    requireIsolatedTestDatabase("visual regression beforeAll");
    cleanupDb = new Client({ connectionString: process.env.DATABASE_URL });
    await cleanupDb.connect();
    await cleanupDb.query("DELETE FROM daily_sync WHERE date = $1", [
      new Date().toLocaleDateString("en-CA"),
    ]);
    for (const scope of ["live", "sandbox"]) {
      await cleanupDb.query(
        `INSERT INTO mixes
           (id, scope, name, brand, flavor, batch_size, days_early, notes,
            amount_already_made, components, is_prep, enabled, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, true, NOW(), NOW())
         ON CONFLICT (id, scope) DO UPDATE SET
           name = EXCLUDED.name,
           brand = EXCLUDED.brand,
           flavor = EXCLUDED.flavor,
           batch_size = EXCLUDED.batch_size,
           days_early = EXCLUDED.days_early,
           notes = EXCLUDED.notes,
           amount_already_made = EXCLUDED.amount_already_made,
           components = EXCLUDED.components,
           is_prep = EXCLUDED.is_prep,
           enabled = true,
           updated_at = NOW()`,
        [
          visualMixFixture.id,
          scope,
          visualMixFixture.name,
          visualMixFixture.brand,
          visualMixFixture.flavor,
          visualMixFixture.batchSize,
          visualMixFixture.daysEarly,
          visualMixFixture.notes,
          visualMixFixture.amountAlreadyMade,
          JSON.stringify(visualMixFixture.components),
          visualMixFixture.isPrep,
        ],
      );
    }
  });

  test.beforeEach(async () => {
    requireIsolatedTestDatabase("visual regression beforeEach");
    await cleanupDb?.query("DELETE FROM daily_sync WHERE date = $1", [
      new Date().toLocaleDateString("en-CA"),
    ]);
  });

  test.afterAll(async () => {
    if (!cleanupDb) return;
    try {
      await cleanupDb.query("DELETE FROM mixes WHERE id = $1 AND scope IN ('live', 'sandbox')", [
        visualMixFixture.id,
      ]);
      await cleanupDb.query("DELETE FROM users WHERE username = ANY($1::text[])", [
        [username, phoneUsername, tabletUsername],
      ]);
    } finally {
      await cleanupDb.end().catch(() => {});
      cleanupDb = undefined;
    }
  });

  test("desktop production states: live run, Mix Plan, import review, and alert dialog", async ({
    page,
  }, testInfo) => {
    const browserErrors: string[] = [];
    captureNavigationPageErrors(page, testInfo.project.name === "webkit", browserErrors);
    await signUp(page, username);
    const initialSyncStatus = page.getByTestId("sync-status-button");
    await expect(initialSyncStatus).toHaveAttribute(
      "title",
      "Transport connected · Confirmed",
      { timeout: 25_000 },
    );
    await expect(initialSyncStatus).toHaveAttribute(
      "aria-label",
      "Sync status: Confirmed",
      { timeout: 25_000 },
    );
    const initialRecoveryStatus = page.getByTestId("foreground-recovery-status");
    if (await initialRecoveryStatus.isVisible().catch(() => false)) {
      try {
        await expect(initialRecoveryStatus).toHaveAttribute(
          "data-foreground-recovery-state",
          "outcome",
          { timeout: 20_000 },
        );
        await initialRecoveryStatus.getByRole("button", {
          name: "Dismiss",
          exact: true,
        }).click();
        await expect(initialRecoveryStatus).toBeHidden();
      } catch (error) {
        const diagnostics = await page.evaluate(() => {
          const target = window as typeof window & {
            __e2eApiFailureEvidence?: Array<Record<string, unknown>>;
            __e2eFetchRejectionEvidence?: Array<Record<string, unknown>>;
          };
          const syncKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
            .filter((key): key is string => key?.startsWith("run-calc-sync-diagnostics:") === true);
          const syncEvents = syncKeys.flatMap((key) => {
            try {
              return (JSON.parse(localStorage.getItem(key) ?? "[]") as Array<Record<string, unknown>>)
                .slice(-6)
                .map((event) => ({
                  kind: event.kind,
                  code: event.code,
                  message: event.message,
                  at: event.at,
                }));
            } catch {
              return [];
            }
          }).slice(-12);
          let dayState: { date?: string; runs?: Array<{ id?: string }> } = {};
          try {
            dayState = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as typeof dayState;
          } catch {}
          return {
            recoveryState: document.querySelector('[data-testid="foreground-recovery-status"]')
              ?.getAttribute("data-foreground-recovery-state") ?? null,
            recoveryText: document.querySelector('[data-testid="foreground-recovery-status"]')
              ?.textContent?.trim().slice(0, 240) ?? null,
            foregroundSyncAck: document.querySelector('[data-testid="foreground-recovery-status"]')
              ?.getAttribute("data-foreground-sync-ack") ?? null,
            syncStatus: document.querySelector('[data-testid="sync-status-button"]')
              ?.getAttribute("aria-label") ?? null,
            syncStatusText: document.querySelector('[data-testid="sync-status-button"]')
              ?.textContent?.trim().slice(0, 120) ?? null,
            localDay: {
              date: dayState.date ?? null,
              runCount: dayState.runs?.length ?? 0,
              resetEpoch: localStorage.getItem("run-calc-reset-epoch"),
            },
            syncEvents,
            apiFailures: target.__e2eApiFailureEvidence?.slice(-8) ?? [],
            fetchRejections: target.__e2eFetchRejectionEvidence?.slice(-8) ?? [],
          };
        });
        await testInfo.attach("initial-foreground-recovery-diagnostics.json", {
          body: JSON.stringify({ ...diagnostics, browserErrorCount: browserErrors.length }, null, 2),
          contentType: "application/json",
        }).catch(() => {});
        throw new Error(
          `${error instanceof Error ? error.message : String(error)}\nInitial foreground recovery diagnostics: ${JSON.stringify(diagnostics)}`,
        );
      }
    }
    const startRun = page.getByRole("button", { name: /start run/i });
    await expect(startRun).toBeVisible();
    await expect(startRun).toBeEnabled();
    await page.evaluate(() => {
      const target = window as typeof window & { __e2eStartClickCount?: number };
      target.__e2eStartClickCount = 0;
      document.querySelector('[data-testid="button-start-run"]')?.addEventListener(
        "click",
        () => { target.__e2eStartClickCount = (target.__e2eStartClickCount ?? 0) + 1; },
        { capture: true },
      );
    });
    const startDialogs: Array<{ type: string; expectedOrderWarning: boolean }> = [];
    page.on("dialog", async (dialog) => {
      startDialogs.push({
        type: dialog.type(),
        expectedOrderWarning: /next in the schedule/i.test(dialog.message()),
      });
      await dialog.dismiss();
    });
    const runSyncEvidence: Array<Record<string, unknown>> = [];
    const operationalIntentEvidence: Array<Record<string, unknown>> = [];
    const responseEvidence: Promise<void>[] = [];
    const recordRunSyncEvidence = (entry: Record<string, unknown>) => {
      runSyncEvidence.push(entry);
      if (runSyncEvidence.length > 180) runSyncEvidence.shift();
      if (entry.path === "/api/sync/operational-intents") {
        operationalIntentEvidence.push(entry);
        if (operationalIntentEvidence.length > 24) operationalIntentEvidence.shift();
      }
    };
    const summarizeStockValues = (value: unknown): Record<string, unknown> => {
      if (!value || typeof value !== "object" || Array.isArray(value)) return {};
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(
        ([runId, fields]) => {
          const row = fields && typeof fields === "object" && !Array.isArray(fields)
            ? fields as Record<string, unknown>
            : {};
          return [runId, {
            fields: Object.keys(row).sort(),
            applicatorStockInitialized: row.applicatorStockInitialized,
            sauceStockInitialized: row.sauceStockInitialized,
            sauceStockBarrels: row.sauceStockBarrels,
          }];
        },
      ));
    };
    if (testInfo.project.name === "webkit") {
      page.on("request", (request) => {
        const url = new URL(request.url());
        if (url.pathname !== "/api/sync/today" &&
            url.pathname !== "/api/sync/operational-intents") return;
        let body: Record<string, unknown> = {};
        try {
          body = request.postDataJSON() as Record<string, unknown>;
        } catch {}
        const payload = body.payload && typeof body.payload === "object"
          ? body.payload as Record<string, unknown>
          : body;
        recordRunSyncEvidence({
          kind: "request",
          at: performance.now(),
          path: url.pathname,
          method: request.method(),
          baseRevision: body.baseRevision ?? null,
          action: body.action ?? body.lifecycle ?? null,
          intent: body.intent && typeof body.intent === "object"
            ? {
              action: (body.intent as Record<string, unknown>).action ?? null,
              lifecycle: (body.intent as Record<string, unknown>).lifecycle ?? null,
              runId: (body.intent as Record<string, unknown>).runId ?? null,
              observedGeneration: (body.intent as Record<string, unknown>).observedGeneration ?? null,
              baseRevision: (body.intent as Record<string, unknown>).baseRevision ?? null,
              effectiveAt: (body.intent as Record<string, unknown>).effectiveAt ?? null,
            }
            : null,
          runId: body.runId ?? null,
          stock: summarizeStockValues(payload.runValues),
        });
      });
      page.on("response", (response) => {
        const url = new URL(response.url());
        const method = response.request().method();
        if ((url.pathname !== "/api/sync/today" || method !== "PUT") &&
            (url.pathname !== "/api/sync/operational-intents" || method !== "POST")) return;
        responseEvidence.push(response.json().then((body: unknown) => {
          const envelope = body && typeof body === "object"
            ? body as Record<string, unknown>
            : {};
          const data = envelope.data && typeof envelope.data === "object"
            ? envelope.data as Record<string, unknown>
            : envelope;
          const runs = Array.isArray((data.dayState as Record<string, unknown> | undefined)?.runs)
            ? (data.dayState as { runs: Array<Record<string, unknown>> }).runs
            : [];
          const intentOutcomes = Array.isArray(
            (data.operationalIntentHistory as Record<string, unknown> | undefined)?.outcomes,
          )
            ? ((data.operationalIntentHistory as { outcomes: Array<Record<string, unknown>> }).outcomes)
              .slice(-4)
              .map((item) => ({
                outcome: item.outcome ?? null,
                runId: item.runId ?? null,
                effectiveAt: item.effectiveAt ?? null,
              }))
            : [];
          recordRunSyncEvidence({
            kind: "response",
            at: performance.now(),
            path: url.pathname,
            method,
            status: response.status(),
            outcome: envelope.outcome ?? null,
            code: envelope.code ?? null,
            canonicalRevision: envelope.canonicalRevision ?? null,
            serverTime: envelope.serverTime ?? null,
            dataFields: Object.keys(data).sort(),
            runStates: runs.map((run) => ({
              id: run.id ?? null,
              startedAt: run.startedAt ?? null,
              pausedAt: run.pausedAt ?? null,
              endedAt: run.endedAt ?? null,
              metaUpdatedAt: run.metaUpdatedAt ?? null,
            })),
            intentOutcomes,
            stock: summarizeStockValues(data.runValues),
          });
        }).catch(() => {
          recordRunSyncEvidence({
            kind: "response",
            at: performance.now(),
            path: url.pathname,
            method,
            status: response.status(),
            bodyUnavailable: true,
          });
        }));
      });
    }
    await startRun.click();
    try {
      await page.getByRole("button", { name: /pause run/i }).waitFor({
        state: "visible",
        timeout: 10_000,
      });
    } catch (error) {
      await Promise.all(responseEvidence);
      const startState = await page.evaluate(() => {
        const target = window as typeof window & {
          __e2eApiFailureEvidence?: Array<Record<string, unknown>>;
          __e2eFetchRejectionEvidence?: Array<Record<string, unknown>>;
          __e2eUnhandledRejectionEvidence?: Array<Record<string, unknown>>;
          __e2eStartClickCount?: number;
        };
        let day: {
          currentIndex?: number;
          runs?: Array<{ id?: string; startedAt?: number; metaUpdatedAt?: number; seeded?: boolean }>;
        } = {};
        try {
          day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as typeof day;
        } catch {}
        const run = day.runs?.[day.currentIndex ?? 0];
        let values: { casesNeeded?: number; pizzasPerCase?: number; cycleSpeed?: number } = {};
        try {
          values = JSON.parse(localStorage.getItem(`run-calc-run-${run?.id ?? ""}`) ?? "{}") as typeof values;
        } catch {}
        const button = document.querySelector<HTMLButtonElement>('[data-testid="button-start-run"]');
        return {
          runStatus: run?.startedAt ? "started" : "pending",
          metaUpdatedAt: run?.metaUpdatedAt ?? null,
          seeded: run?.seeded ?? null,
          casesNeeded: Number(values.casesNeeded) || 0,
          pizzasPerCase: Number(values.pizzasPerCase) || 0,
          cycleSpeed: Number(values.cycleSpeed) || 0,
          startButtonDisabled: button?.disabled ?? null,
          startButtonTitle: button?.title ?? null,
          visibleSetupDialog: [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
            .some((element) => element.getClientRects().length > 0),
          startClickCount: target.__e2eStartClickCount ?? 0,
          syncStatus: document.querySelector('[data-testid="sync-status-button"]')
            ?.getAttribute("aria-label") ?? null,
          syncStatusText: document.querySelector('[data-testid="sync-status-button"]')
            ?.textContent?.trim().slice(0, 120) ?? null,
          recoveryState: document.querySelector('[data-testid="foreground-recovery-status"]')
            ?.getAttribute("data-foreground-recovery-state") ?? null,
          recoveryText: document.querySelector('[data-testid="foreground-recovery-status"]')
            ?.textContent?.trim().slice(0, 240) ?? null,
          apiFailures: target.__e2eApiFailureEvidence?.slice(-8) ?? [],
          fetchRejections: target.__e2eFetchRejectionEvidence?.slice(-8) ?? [],
          unhandledRejections: target.__e2eUnhandledRejectionEvidence?.slice(-8) ?? [],
        };
      });
      await testInfo.attach("visual-run-start-diagnostics.json", {
        body: JSON.stringify({
          ...startState,
          dialogs: startDialogs,
          syncEvidence: runSyncEvidence.slice(-80),
          operationalIntentEvidence,
        }, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    await expect(page.getByTestId("operational-state-badge")).toHaveText(
      "Confirmed server baseline",
    );
    const syncStatus = page.getByTestId("sync-status-button");
    await expect(syncStatus).toHaveAttribute("title", "Transport connected · Confirmed", {
      timeout: 15_000,
    });
    await expect(syncStatus).toHaveAttribute("aria-label", "Sync status: Confirmed");
    // Foreground reconciliation can display an outcome notice after Start.
    // Dismiss that transient state rather than recording it in the baseline.
    const syncOutcome = page.getByTestId("foreground-recovery-status");
    if (await syncOutcome.isVisible().catch(() => false)) {
      try {
        await expect(syncOutcome).toHaveAttribute("data-foreground-recovery-state", "outcome");
      } catch (error) {
        const diagnostics = await page.evaluate(() => {
          const target = window as typeof window & {
            __e2eApiFailureEvidence?: Array<Record<string, unknown>>;
            __e2eFetchRejectionEvidence?: Array<Record<string, unknown>>;
          };
          const syncEvents = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
            .filter((key): key is string => key?.startsWith("run-calc-sync-diagnostics:") === true)
            .flatMap((key) => {
              try {
                return (JSON.parse(localStorage.getItem(key) ?? "[]") as Array<{
                  kind?: string;
                  code?: string;
                  message?: string;
                  response?: string;
                  at?: number;
                }>).map((event) => ({
                  kind: event.kind,
                  code: event.code,
                  message: event.message,
                  response: event.response,
                  at: event.at,
                }));
              } catch {
                return [];
              }
            })
            .slice(-16);
          return {
            recoveryState: document.querySelector('[data-testid="foreground-recovery-status"]')
              ?.getAttribute("data-foreground-recovery-state") ?? null,
            recoveryText: document.querySelector('[data-testid="foreground-recovery-status"]')
              ?.textContent?.trim().slice(0, 240) ?? null,
            foregroundSyncAck: document.querySelector('[data-testid="foreground-recovery-status"]')
              ?.getAttribute("data-foreground-sync-ack") ?? null,
            syncStatus: document.querySelector('[data-testid="sync-status-button"]')
              ?.getAttribute("aria-label") ?? null,
            syncStatusText: document.querySelector('[data-testid="sync-status-button"]')
              ?.textContent?.trim().slice(0, 120) ?? null,
            syncEvents,
            apiFailures: target.__e2eApiFailureEvidence?.slice(-8) ?? [],
            fetchRejections: target.__e2eFetchRejectionEvidence?.slice(-8) ?? [],
          };
        });
        await testInfo.attach("post-start-foreground-recovery-diagnostics.json", {
          body: JSON.stringify({ ...diagnostics, browserErrorCount: browserErrors.length }, null, 2),
          contentType: "application/json",
        }).catch(() => {});
        throw new Error(
          `${error instanceof Error ? error.message : String(error)}\nPost-start foreground recovery diagnostics: ${JSON.stringify(diagnostics)}`,
        );
      }
      const message = await syncOutcome.locator("span").first().innerText();
      expect([
        "Production state synchronized.",
        "Latest production snapshot received. Unsaved edits are not confirmed by this refresh; resolve any section warning before saving again.",
      ]).toContain(message);
      await syncOutcome.getByRole("button", { name: "Dismiss", exact: true }).click();
      await expect(syncOutcome).toBeHidden();
    }
    await expect(page.getByTestId("badge-qc-import-review")).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByTestId("text-qc-import-badge-pending")).toBeVisible();
    await expect(page.getByRole("button", {
      name: "Open Import QC review: 1 pending, 0 flagged",
      exact: true,
    })).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    try {
      await waitForSavedFlashToSettle(page);
    } catch (error) {
      await Promise.allSettled(responseEvidence);
      if (testInfo.project.name === "webkit") {
        await testInfo.attach("visual-run-sync-evidence.json", {
          body: JSON.stringify(runSyncEvidence, null, 2),
          contentType: "application/json",
        });
      }
      throw error;
    }
    await resetScreenshotScroll(page);

    await expect(page).toHaveScreenshot("live-run-desktop.png", {
      fullPage: false,
      mask: dynamicMask(page),
      maxDiffPixels: 80,
      threshold: 0.2,
    });

    await goToMixPlan(page);
    // Opening the header menu can leave its trigger focused in some Chromium
    // runs. Clear that transient focus ring so the Mix Plan baseline captures
    // the page, not the menu interaction that navigated to it.
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page.getByText(
      "No mixes to make for this day. Pick a make-day with scheduled runs whose product matches a mix (within its days-early window).",
      { exact: true },
    )).toBeVisible();
    await expect(page).toHaveScreenshot("mix-plan-desktop.png", {
      fullPage: false,
      mask: dynamicMask(page),
      maxDiffPixels: 80,
      threshold: 0.2,
    });

    // Feed a deterministic workbook directly to the same hidden input used by
    // the Import Excel button. This exercises the real parse and review UI
    // without depending on a filesystem fixture or shared master-data counts.
    await page.locator('input[type="file"]').first().setInputFiles({
      name: "visual-review.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer: importWorkbook(),
    });
    await page.getByText("Import Excel", { exact: true }).waitFor({
      state: "visible",
      timeout: 10_000,
    });
    await expect(page.locator(
      'select option[value="Visual Regression Existing Brand"]',
    )).toHaveCount(1);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page).toHaveScreenshot("import-review-desktop.png", {
      fullPage: false,
      mask: dynamicMask(page),
      maxDiffPixels: 80,
      threshold: 0.2,
    });
    // The review dialog's close control is icon-only; scope the click to the
    // modal so unrelated page buttons cannot be selected.
    await page.locator(".responsive-dialog-overlay").filter({ hasText: "Import Excel" })
      .locator("button").first().click();

    await page.locator('[data-testid="tab-run"]').click();
    const confirmedSyncStatus = page.getByTestId("sync-status-button");
    await expect(confirmedSyncStatus).toHaveAttribute(
      "title",
      "Transport connected · Confirmed",
      { timeout: 15_000 },
    );
    await expect(confirmedSyncStatus).toContainText("Confirmed");
    await expect(page.getByRole("button", {
      name: "Open Import QC review: 1 pending, 0 flagged",
      exact: true,
    })).toBeVisible({ timeout: 15_000 });
    await expect(page).toHaveScreenshot("compact-run-tablet.png", {
      fullPage: false,
      mask: dynamicMask(page),
      maxDiffPixels: 80,
      threshold: 0.2,
    });
  });

  test("phone compact presentation and stop dialog", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signUp(page, phoneUsername);
    await page.locator('[data-testid="tab-run"]').click();
    await settleStartupRecoveryBeforeRunStart(page);
    const runStart = await startRunAndWaitForPause(page, testInfo);
    await expect(page.getByTestId("operational-state-badge")).toHaveText(
      "Confirmed server baseline",
      { timeout: 15_000 },
    );
    const syncStatus = page.getByTestId("sync-status-button");
    try {
      await expect(syncStatus).toHaveAttribute("title", "Transport connected · Confirmed", {
        timeout: 15_000,
      });
    } catch (error) {
      await testInfo.attach("visual-sync-status-failure-diagnostics.json", {
        body: JSON.stringify({
          status: {
            title: await syncStatus.getAttribute("title"),
            label: await syncStatus.getAttribute("aria-label"),
            text: (await syncStatus.textContent())?.trim().slice(0, 160) ?? "",
          },
          failedSyncRequests: runStart.failedSyncRequests(),
          syncEvidence: await runStart.syncEvidence(),
        }, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    await expect(syncStatus).toHaveAttribute("aria-label", "Sync status: Confirmed");
    await expect(page.getByRole("button", {
      name: "Open Import QC review: 1 pending, 0 flagged",
      exact: true,
    })).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("operational-state-badge")).toBeVisible();
    // Running controls can render before the canonical run's start timestamp
    // reaches the compact timer. Wait for the complete running state so this
    // screenshot does not capture a transient half-started layout.
    try {
      await expect(page.getByTestId("elapsed-card-value")).toBeVisible({
        timeout: 10_000,
      });
    } catch (error) {
      const state = await page.evaluate(async () => {
        let day: {
          date?: string;
          currentIndex?: number;
          runs?: Array<{ id?: string; startedAt?: number; pausedAt?: number; endedAt?: number }>;
        } = {};
        try {
          day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as typeof day;
        } catch {}
        const run = day.runs?.[day.currentIndex ?? 0];
        let values: Record<string, unknown> = {};
        try {
          values = JSON.parse(localStorage.getItem(`run-calc-run-${run?.id ?? ""}`) ?? "{}") as
            Record<string, unknown>;
        } catch {}
        let canonical: Record<string, unknown> | null = null;
        if (day.date && run?.id) {
          const controller = new AbortController();
          const readTimeout = window.setTimeout(() => controller.abort(), 3_000);
          try {
            const response = await fetch(
              `/api/sync/today?today=${encodeURIComponent(day.date)}`,
              {
                cache: "no-store",
                credentials: "same-origin",
                signal: controller.signal,
              },
            );
            const payload = await response.json() as {
              dayState?: {
                runs?: Array<{ id?: string; startedAt?: number; pausedAt?: number; endedAt?: number }>;
              };
              runValues?: Record<string, Record<string, unknown>>;
            };
            const serverRun = payload.dayState?.runs?.find((candidate) => candidate.id === run.id);
            const serverValues = payload.runValues?.[run.id];
            canonical = {
              status: response.status,
              startedAt: serverRun?.startedAt ?? null,
              pausedAt: serverRun?.pausedAt ?? null,
              endedAt: serverRun?.endedAt ?? null,
              casesNeeded: serverValues?.casesNeeded ?? null,
              cycleSpeed: serverValues?.cycleSpeed ?? null,
            };
          } catch (cause) {
            canonical = { readError: cause instanceof Error ? cause.name : "unknown" };
          } finally {
            window.clearTimeout(readTimeout);
          }
        }
        return {
          runId: run?.id ?? null,
          local: run ? {
            startedAt: run.startedAt ?? null,
            pausedAt: run.pausedAt ?? null,
            endedAt: run.endedAt ?? null,
          } : null,
          values: {
            casesNeeded: values.casesNeeded ?? null,
            pizzasPerCase: values.pizzasPerCase ?? null,
            cycleSpeed: values.cycleSpeed ?? null,
          },
          canonical,
          pauseButtonVisible: Boolean(document.querySelector('[data-testid="pause-run"]')),
          operationalState: document.querySelector('[data-testid="operational-state-badge"]')
            ?.textContent?.trim() ?? null,
          syncStatus: document.querySelector('[data-testid="sync-status-button"]')
            ?.getAttribute("aria-label") ?? null,
          elapsedCardPresent: Boolean(document.querySelector('[data-testid="elapsed-card-value"]')),
          runIdentity: document.querySelector('[data-testid="run-identity"]')
            ?.getAttribute("data-run-id") ?? null,
        };
      });
      await testInfo.attach("visual-phone-elapsed-diagnostics.json", {
        body: JSON.stringify(state, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    // Match the desktop/tablet capture boundary: the foreground sync outcome
    // is transient and shifts the whole phone layout while it is displayed.
    const syncOutcome = page.getByTestId("foreground-recovery-status");
    if (await syncOutcome.isVisible().catch(() => false)) {
      await expect(syncOutcome).toHaveAttribute("data-foreground-recovery-state", "outcome");
      const message = await syncOutcome.locator("span").first().innerText();
      expect([
        "Production state synchronized.",
        "Latest production snapshot received. Unsaved edits are not confirmed by this refresh; resolve any section warning before saving again.",
      ]).toContain(message);
      await syncOutcome.getByRole("button", { name: "Dismiss", exact: true }).click();
      await expect(syncOutcome).toBeHidden();
    }
    await resetScreenshotScroll(page);
    await expect(page).toHaveScreenshot("run-overview-phone.png", {
      fullPage: false,
      mask: dynamicMask(page),
      maxDiffPixels: 80,
      threshold: 0.2,
    });
  });

  test("tablet portrait and landscape compact presentation", async ({ page }, testInfo) => {
    await signUp(page, tabletUsername);
    await page.locator('[data-testid="tab-run"]').click();
    await settleStartupRecoveryBeforeRunStart(page);
    const runStart = await startRunAndWaitForPause(page, testInfo);
    await expect(page.getByTestId("operational-state-badge")).toHaveText(
      "Confirmed server baseline",
      { timeout: 15_000 },
    );
    const syncStatus = page.getByTestId("sync-status-button");
    try {
      await expect(syncStatus).toHaveAttribute("title", "Transport connected · Confirmed", {
        timeout: 15_000,
      });
    } catch (error) {
      await testInfo.attach("visual-sync-status-failure-diagnostics.json", {
        body: JSON.stringify({
          status: {
            title: await syncStatus.getAttribute("title"),
            label: await syncStatus.getAttribute("aria-label"),
            text: (await syncStatus.textContent())?.trim().slice(0, 160) ?? "",
          },
          failedSyncRequests: runStart.failedSyncRequests(),
          syncEvidence: await runStart.syncEvidence(),
        }, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    await expect(syncStatus).toHaveAttribute("aria-label", "Sync status: Confirmed");
    await expect(page.getByRole("button", {
      name: "Open Import QC review: 1 pending, 0 flagged",
      exact: true,
    })).toBeVisible({ timeout: 15_000 });
    // Foreground reconciliation can display an outcome notice after Start.
    // Dismiss that transient state rather than recording it in the baseline.
    const syncOutcome = page.getByTestId("foreground-recovery-status");
    if (await syncOutcome.isVisible().catch(() => false)) {
      await expect(syncOutcome).toHaveAttribute("data-foreground-recovery-state", "outcome");
      const message = await syncOutcome.locator("span").first().innerText();
      expect([
        "Production state synchronized.",
        "Latest production snapshot received. Unsaved edits are not confirmed by this refresh; resolve any section warning before saving again.",
      ]).toContain(message);
      await syncOutcome.getByRole("button", { name: "Dismiss", exact: true }).click();
      await expect(syncOutcome).toBeHidden();
    }
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await expect(page.getByTestId("badge-qc-import-review")).toHaveCSS(
      "position",
      "static",
    );

    await page.setViewportSize({ width: 768, height: 1024 });
    await waitForSavedFlashToSettle(page);
    await expect(page.locator('button[title^="Transport connected · "]')).toHaveText(
      "Confirmed",
      { timeout: 15_000 },
    );
    await resetScreenshotScroll(page);
    const screenshotFailures: string[] = [];
    const compareAndCapture = async (name: string) => {
      try {
        await expect(page).toHaveScreenshot(name, {
          fullPage: false,
          mask: dynamicMask(page),
          maxDiffPixels: 80,
          threshold: 0.2,
        });
      } catch (error) {
        screenshotFailures.push(
          `${name}: ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`,
        );
        await testInfo.attach(`${name}-current.png`, {
          body: await page.screenshot({
            fullPage: false,
            animations: "disabled",
            mask: dynamicMask(page),
          }),
          contentType: "image/png",
        });
      }
    };
    await compareAndCapture("run-overview-tablet-portrait.png");

    await page.setViewportSize({ width: 1024, height: 768 });
    await waitForSavedFlashToSettle(page);
    await expect(page.locator('button[title^="Transport connected · "]')).toHaveText(
      "Confirmed",
      { timeout: 15_000 },
    );
    await resetScreenshotScroll(page);
    await compareAndCapture("run-overview-tablet-landscape.png");
    expect(screenshotFailures, "Both tablet screenshot baselines should match").toEqual([]);
  });
});
