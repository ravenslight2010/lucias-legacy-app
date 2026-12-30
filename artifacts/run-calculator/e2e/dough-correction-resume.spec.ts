/**
 * E2E: a manager's Dough supply correction pauses only Dough tracking.
 *
 * This suite is intentionally isolated from the destructive live-day browser
 * suite and from the Packaging correction/sync-status coverage. It drives the
 * responsive web UI, then observes the real sync payloads to ensure the
 * timed Dough pause expires cleanly instead of replaying stale elapsed time.
 */

import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { Client } from "pg";
import {
  DEFAULT_MANAGER_CAPABILITIES,
  cleanupTestUsers,
  requireIsolatedTestDatabase,
  uniqueTestId,
} from "./isolation";
import { captureNavigationPageErrors } from "./breakPlanningEvidence";
import { signUpAndHandleOnboarding } from "./onboarding";

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const MAX_TRAY_PAUSE_MS = 35_000;
const testUsernames = new Set<string>();

type SyncDoughObservation = {
  requestAt: number;
  runId?: string;
  traysOnLine?: number;
  batchesReady?: number;
  casesOnCurrentSkid?: number;
  skidsCompleted?: number;
};

function parseVisibleNumber(text: string | null): number {
  const value = Number.parseFloat((text ?? "").replace(/,/g, ""));
  if (!Number.isFinite(value)) {
    throw new Error(`Expected a numeric output, received ${JSON.stringify(text)}`);
  }
  return value;
}

async function deleteTodaySyncRow(): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await db.query("DELETE FROM daily_sync WHERE date = $1", [
      new Date().toISOString().slice(0, 10),
    ]);
  } finally {
    await db.end().catch(() => {});
  }
}

async function promoteToManager(page: Page): Promise<void> {
  const identity = await page.evaluate(async () => {
    const response = await fetch("/api/me", { cache: "no-store" });
    return response.ok ? (await response.json()) as { userId?: string } : null;
  });
  expect(identity?.userId, "signed-in user id").toBeTruthy();

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await db.query(
      "UPDATE roles SET capabilities = $1::jsonb, updated_at = NOW() WHERE name = 'manager'",
      [JSON.stringify(DEFAULT_MANAGER_CAPABILITIES)],
    );
    await db.query(
      `INSERT INTO user_roles (user_id, role)
       VALUES ($1, 'manager')
       ON CONFLICT (user_id) DO UPDATE SET role = 'manager', updated_at = NOW()`,
      [identity!.userId],
    );
  } finally {
    await db.end().catch(() => {});
  }
}

async function openLineSetup(page: Page): Promise<void> {
  const details = page.locator("details").filter({
    has: page.locator("summary", { hasText: /line.?setup/i }),
  }).first();
  await details.waitFor({ state: "attached", timeout: 10_000 });
  if (!(await details.evaluate((element) => (element as HTMLDetailsElement).open))) {
    await details.locator("summary").click();
  }
}

async function setNumberField(page: Page, testId: string, value: string): Promise<void> {
  const input = page.getByTestId(testId);
  await input.fill(value);
  await input.press("Tab");
  await expect(input).toHaveValue(value);
}

async function setRunInputs(page: Page): Promise<void> {
  await page.getByTestId("button-start-run").waitFor({ state: "visible", timeout: 15_000 });
  await configureLineSetup(page);
}

async function settleStartupBeforeEditing(page: Page): Promise<void> {
  const recovery = page.getByTestId("foreground-recovery-status");
  if (await recovery.isVisible().catch(() => false)) {
    await expect(recovery).toHaveAttribute("data-foreground-recovery-state", "outcome", {
      timeout: 20_000,
    });
    const message = await recovery.locator("span").first().innerText();
    expect([
      "Production state synchronized.",
      "Latest production snapshot received. Unsaved edits are not confirmed by this refresh; resolve any section warning before saving again.",
    ]).toContain(message);
    await recovery.getByRole("button", { name: "Dismiss", exact: true }).click();
    await expect(recovery).toBeHidden();
  }

  const syncStatus = page.getByTestId("sync-status-button");
  await expect(syncStatus).toHaveAttribute("aria-label", "Sync status: Confirmed", {
    timeout: 20_000,
  });
  await syncStatus.click();
  await expect(
    page.getByText("Pending writes", { exact: true })
      .locator("xpath=following-sibling::strong[1]"),
  ).toHaveText("0", { timeout: 20_000 });
  await expect(
    page.getByText("Offline actions", { exact: true })
      .locator("xpath=following-sibling::strong[1]"),
  ).toHaveText("0 active", { timeout: 20_000 });
  await syncStatus.click();
}

async function waitForCanonicalRunValues(
  page: Page,
  expected: Record<string, number>,
): Promise<void> {
  const identity = await page.getByTestId("run-identity").getAttribute("data-run-id");
  const date = await page.evaluate(() => {
    const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as { date?: string };
    return day.date ?? "";
  });
  if (!identity) throw new Error("Selected run identity is missing");
  expect(date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  let latestObservation: {
    status: number;
    runPresent: boolean;
    values: Record<string, unknown>;
  } | null = null;
  try {
    await expect.poll(async () => {
      const response = await page.request.get(
        `/api/sync/today?today=${encodeURIComponent(date)}`,
        { headers: { "cache-control": "no-cache" } },
      );
      if (!response.ok()) {
        latestObservation = { status: response.status(), runPresent: false, values: {} };
        return false;
      }
      const canonical = await response.json() as {
        dayState?: { runs?: Array<{ id?: string }> };
        runValues?: Record<string, Record<string, unknown>>;
      };
      const runPresent = canonical.dayState?.runs?.some((run) => run.id === identity) === true;
      const runValues = canonical.runValues?.[identity];
      const values = Object.fromEntries(
        Object.keys(expected).map((field) => [field, runValues?.[field] ?? null]),
      );
      latestObservation = { status: response.status(), runPresent, values };
      return runPresent && Object.entries(expected).every(([field, value]) =>
        runValues?.[field] === value,
      );
    }, {
      timeout: 25_000,
      message: "the selected run did not adopt its first canonical form values",
    }).toBe(true);
  } catch (error) {
    throw new Error(
      `The selected run did not adopt its first canonical form values. ` +
        `Expected ${JSON.stringify(expected)}; last canonical observation: ` +
        `${JSON.stringify(latestObservation)}.`,
      { cause: error },
    );
  }
}

async function configureLineSetup(page: Page): Promise<void> {
  await openLineSetup(page);

  // The large run need keeps the line active throughout the correction window.
  await setNumberField(page, "input-casesNeeded", "200");
  // A fresh blank run is local-only until its first edit. Confirm that first
  // write before continuing so a startup baseline cannot interrupt the setup.
  await waitForCanonicalRunValues(page, { casesNeeded: 200 });
  await setNumberField(page, "input-cycleSpeed", "60");
  await setNumberField(page, "input-crustsPerCycle", "1");
  await setNumberField(page, "input-pizzasPerCase", "1");
  await setNumberField(page, "input-casesPerSkid", "10");
  await setNumberField(page, "input-freezerTime", "0");
  // Keep the one-tray Dough pause well beyond the next Packaging case
  // boundary, including its client/server scheduling margin.
  await setNumberField(page, "input-doughballsPerTray", "24");
  await setNumberField(page, "input-doughBatchYield", "4");
  await waitForCanonicalRunValues(page, {
    casesNeeded: 200,
    cycleSpeed: 60,
    crustsPerCycle: 1,
    pizzasPerCase: 1,
    casesPerSkid: 10,
    freezerTime: 0,
    doughballsPerTray: 24,
    doughBatchYield: 4,
  });

  for (const [testId, expected] of [
    ["input-casesNeeded", "200"],
    ["input-cycleSpeed", "60"],
    ["input-crustsPerCycle", "1"],
    ["input-pizzasPerCase", "1"],
    ["input-casesPerSkid", "10"],
    ["input-freezerTime", "0"],
    ["input-doughballsPerTray", "24"],
    ["input-doughBatchYield", "4"],
  ] as const) {
    await expect(page.getByTestId(testId)).toHaveValue(expected);
  }
}

async function readStepperValue(page: Page, testId: string): Promise<number> {
  return parseVisibleNumber(await page.getByTestId(testId).inputValue());
}

function captureSyncDoughWrites(page: Page, runId: string): SyncDoughObservation[] {
  const observations: SyncDoughObservation[] = [];
  page.on("request", (request) => {
    if (
      request.method() !== "PUT"
      || !/\/api\/sync\/(?:\d{4}-\d{2}-\d{2}|today)(?:\?|$)/.test(request.url())
    ) {
      return;
    }

    try {
      const body = JSON.parse(request.postData() ?? "") as {
        payload?: {
          runValues?: Record<string, {
            traysOnLine?: number;
            batchesReady?: number;
            casesOnCurrentSkid?: number;
            skidsCompleted?: number;
          }>;
        };
      };
      const values = body.payload?.runValues?.[runId];
      if (!values) return;
      observations.push({
        requestAt: Date.now(),
        runId,
        traysOnLine: values.traysOnLine,
        batchesReady: values.batchesReady,
        casesOnCurrentSkid: values.casesOnCurrentSkid,
        skidsCompleted: values.skidsCompleted,
      });
    } catch {
      // A malformed request will be surfaced by the browser/API assertions;
      // do not let request instrumentation change the user journey.
    }
  });
  return observations;
}

async function readCanonicalDoughValues(
  page: Page,
  runId: string,
): Promise<{ traysOnLine?: number; batchesReady?: number } | null> {
  const today = new Date().toISOString().slice(0, 10);
  const response = await page.request.get(`/api/sync/today?today=${today}`);
  if (!response.ok()) return null;
  const body = await response.json() as {
    operationalProjection?: {
      runId?: string;
      counters?: { traysOnLine?: number; batchesReady?: number };
    };
  };
  const projection = body.operationalProjection;
  if (projection?.runId !== runId || !projection.counters) return null;
  return {
    traysOnLine: projection.counters.traysOnLine,
    batchesReady: projection.counters.batchesReady,
  };
}

async function readCanonicalCaseProgress(page: Page, runId: string): Promise<{
  casesCompleted?: number;
  serverTime?: number;
  canonicalRevision?: number;
  runValues?: {
    casesNeeded?: number;
    cycleSpeed?: number;
    pizzasPerCase?: number;
    casesOnCurrentSkid?: number;
    skidsCompleted?: number;
  };
  calculatedPpm?: number;
  runStatus?: string;
  runStartedAt?: number;
  caseCoordination?: { sequence?: number; nextDueAt?: number; updatedAt?: number } | null;
  packagingProgress?: { correctionGeneration?: number; manualOverrideUntil?: number } | null;
  caseWallClock?: {
    caseNextDueMs?: number;
    caseClaimRetry?: boolean;
    lastExpectedCases?: number;
  } | null;
} | null> {
  const today = new Date().toISOString().slice(0, 10);
  const response = await page.request.get(`/api/sync/today?today=${today}`);
  if (!response.ok()) return null;
  const body = await response.json() as {
    operationalProjection?: {
      runId?: string;
      counters?: { casesCompleted?: number };
      calc?: { ppm?: number };
    };
    runValues?: Record<string, {
      casesNeeded?: number;
      cycleSpeed?: number;
      pizzasPerCase?: number;
      casesOnCurrentSkid?: number;
      skidsCompleted?: number;
    }>;
    dayState?: { runs?: Array<{ id?: string; status?: string; startedAt?: number }> };
    autoTrackCoordination?: {
      runs?: Record<string, Record<string, {
        sequence?: number;
        nextDueAt?: number;
        updatedAt?: number;
      }>>;
    };
    packagingProgress?: Record<string, {
      correctionGeneration?: number;
      manualOverrideUntil?: number;
    }>;
    autoTrackServerState?: {
      wallClockBookkeeping?: Record<string, {
        caseNextDueMs?: number;
        caseClaimRetry?: boolean;
        lastExpectedCases?: number;
      }>;
    };
    serverTime?: number;
    canonicalRevision?: number;
  };
  const projection = body.operationalProjection;
  if (projection?.runId !== runId) return null;
  return {
    casesCompleted: projection.counters?.casesCompleted,
    serverTime: body.serverTime,
    canonicalRevision: body.canonicalRevision,
    runValues: body.runValues?.[runId],
    calculatedPpm: projection.calc?.ppm,
    runStatus: body.dayState?.runs?.find((run) => run.id === runId)?.status,
    runStartedAt: body.dayState?.runs?.find((run) => run.id === runId)?.startedAt,
    caseCoordination: body.autoTrackCoordination?.runs?.[runId]?.case ?? null,
    packagingProgress: body.packagingProgress?.[runId] ?? null,
    caseWallClock: body.autoTrackServerState?.wallClockBookkeeping?.[runId] ?? null,
  };
}

async function observeDoughTimerControlEvents(page: Page, runId: string): Promise<void> {
  await page.evaluate((targetRunId) => {
    const host = window as typeof window & { __doughTimerControlObservations?: unknown[] };
    const observations: unknown[] = [];
    host.__doughTimerControlObservations = observations;
    const record = (kind: string, detail: Record<string, unknown>, defaultPrevented: boolean) => {
      const selected = kind === "published"
        ? detail
        : (detail[targetRunId] as Record<string, unknown> | undefined);
      let localControls: Record<string, Record<string, unknown>> = {};
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem("run-calculator:dough-timer-controls") ?? "{}");
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          localControls = parsed as typeof localControls;
        }
      } catch {}
      let run: { id?: string; metaUpdatedAt?: number; startedAt?: number } | undefined;
      try {
        const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as {
          runs?: Array<{ id?: string; metaUpdatedAt?: number; startedAt?: number }>;
        };
        run = day.runs?.find((candidate) => candidate.id === targetRunId);
      } catch {}
      const local = localControls[targetRunId];
      const expectedGeneration = run
        ? `${run.id}:${run.metaUpdatedAt ?? run.startedAt ?? 0}`.slice(0, 160)
        : "";
      observations.push({
        kind,
        accepted: kind === "published" ? !defaultPrevented : undefined,
        targetsCurrentRun: kind === "published"
          ? detail.runId === targetRunId
          : selected !== undefined,
        paused: Number(selected?.pausedAt) > 0,
        generationMatchesLocalRun: !!selected && selected.generation === expectedGeneration,
        localControlPresent: !!local,
        localControlPaused: Number(local?.pausedAt) > 0,
      });
    };
    window.addEventListener("run-calculator:dough-timer-control", (event) => {
      const custom = event as CustomEvent<Record<string, unknown>>;
      record("published", custom.detail ?? {}, event.defaultPrevented);
    });
    window.addEventListener("run-calculator:dough-timer-control-adopt", (event) => {
      const custom = event as CustomEvent<Record<string, unknown>>;
      record("adopted", custom.detail ?? {}, event.defaultPrevented);
    });
  }, runId);
}

async function advanceServerToFirstTrayTick(page: Page): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  type Snapshot = {
    serverTime?: number;
    operationalProjection?: {
      due?: { entries?: Array<{ channel: string; dueAt: number }> };
    };
  };
  let snapshot: Snapshot | undefined;
  await expect.poll(async () => {
    const response = await page.request.get(`/api/sync/today?today=${today}`);
    if (!response.ok()) return null;
    snapshot = await response.json() as Snapshot;
    return snapshot.operationalProjection?.due?.entries
      ?.find((entry) => entry.channel === "tray-consume")?.dueAt ?? null;
  }, {
    timeout: 15_000,
    intervals: [100, 250, 500],
    message: "authoritative tray-consume due time",
  }).toEqual(expect.any(Number));
  if (!snapshot) throw new Error("read the current authoritative tray schedule");
  const trayDueAt = snapshot.operationalProjection?.due?.entries
    ?.find((entry) => entry.channel === "tray-consume")?.dueAt;
  expect(Number.isFinite(trayDueAt), "authoritative tray-consume due time").toBe(true);

  // Release-browser tests use this test-only endpoint to drive the same
  // authoritative server tick without relying on background wall-clock timing.
  const nowMs = Math.max(snapshot.serverTime ?? Date.now(), Math.ceil(trayDueAt!)) + 1;
  const tick = await page.request.post(`/api/sync/e2e/auto-track-tick?today=${today}`, {
    data: { nowMs },
  });
  expect(tick.ok(), `authoritative tray fixture tick failed: ${tick.status()}`).toBe(true);
  const result = await tick.json() as { accepted?: number };
  expect(Number.isInteger(result.accepted), "tick response must report accepted events").toBe(true);
  expect(result.accepted, "first authoritative tray tick should be accepted").toBeGreaterThan(0);
}

async function advanceServerCaseWhileDoughPaused(page: Page, runId: string): Promise<number> {
  const before = await readCanonicalCaseProgress(page, runId);
  expect(before?.casesCompleted, "read the canonical case count before its due tick").toEqual(expect.any(Number));
  expect(before?.caseCoordination?.nextDueAt, "read the next authoritative case boundary").toEqual(expect.any(Number));
  const control = await page.evaluate((targetRunId) => {
    try {
      const controls = JSON.parse(localStorage.getItem("run-calculator:dough-timer-controls") ?? "{}") as
        Record<string, { generation?: string; pausedAt?: number; resumeAt?: number }>;
      const value = controls[targetRunId];
      return value ? {
        generation: value.generation ?? null,
        pausedAt: value.pausedAt ?? 0,
        resumeAt: value.resumeAt ?? 0,
      } : null;
    } catch {
      return null;
    }
  }, runId);
  expect(control?.pausedAt, "Dough-only pause must be active before the case tick").toBeGreaterThan(0);

  const today = new Date().toISOString().slice(0, 10);
  // Use the authoritative next due boundary as the deterministic test clock.
  // Wall-clock time can pass the short Dough pause while the browser waits for
  // canonical correction evidence, even though the due boundary was inside it.
  const nowMs = Math.ceil(before!.caseCoordination!.nextDueAt!) + 1;
  expect(nowMs, "the authoritative case boundary must fall inside the Dough-only pause")
    .toBeLessThan(control!.resumeAt!);
  const tick = await page.request.post(`/api/sync/e2e/auto-track-tick?today=${today}`, {
    data: { nowMs },
  });
  expect(tick.ok(), `authoritative case fixture tick failed: ${tick.status()}`).toBe(true);
  const result = await tick.json() as { accepted?: number; outcomes?: unknown };
  expect(result.accepted, `the due case channel should accept a server tick: ${JSON.stringify(result.outcomes)}`)
    .toBeGreaterThan(0);
  await expect.poll(async () => {
    const current = await readCanonicalCaseProgress(page, runId);
    return current?.casesCompleted ?? before!.casesCompleted!;
  }, {
    timeout: 5_000,
    intervals: [100, 250, 500],
    message: "the authoritative packaging case tick should publish while Dough timers remain paused",
  }).toBeGreaterThan(before!.casesCompleted!);
  return before!.casesCompleted!;
}

test.beforeEach(async () => {
  requireIsolatedTestDatabase("Dough correction resume browser beforeEach");
  await deleteTodaySyncRow();
});

test.afterAll(async () => {
  await deleteTodaySyncRow();
  if (!process.env.DATABASE_URL || testUsernames.size === 0) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await cleanupTestUsers(db, testUsernames);
  } finally {
    await db.end().catch(() => {});
  }
});

test("manager Dough corrections resume without a catch-up write", async ({
  page,
}, testInfo: TestInfo) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });

  const browserErrors: string[] = [];
  const todaySyncResponses: Array<{ method: string; status: number }> = [];
  captureNavigationPageErrors(
    page,
    testInfo.project.name === "webkit",
    browserErrors,
  );
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname === "/api/sync/today") {
      todaySyncResponses.push({
        method: response.request().method(),
        status: response.status(),
      });
    }
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  const username = uniqueTestId("e2e_dough_correction_manager");
  testUsernames.add(username);
  await signUpAndHandleOnboarding(page, username, PASSWORD, {
    signupCode: SIGNUP_CODE,
  });
  await promoteToManager(page);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  const manager = await page.evaluate(async () => {
    const response = await fetch("/api/me", { cache: "no-store" });
    return response.ok ? (await response.json()) as { role?: string } : null;
  });
  expect(manager?.role, "browser session role").toBe("manager");

  await page.getByTestId("tab-run").click();
  await settleStartupBeforeEditing(page);
  await setRunInputs(page);
  await page.getByTestId("button-start-run").click();
  await page.getByRole("button", { name: /pause.?run/i }).waitFor({
    state: "visible",
    timeout: 15_000,
  });

  const runId = await page.evaluate(() => {
    const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as {
      runs?: Array<{ id?: string }>;
      currentIndex?: number;
    };
    const run = day.runs?.[day.currentIndex ?? 0];
    if (!run?.id) throw new Error("Started run was not persisted locally");
    return run.id;
  });
  const syncWrites = captureSyncDoughWrites(page, runId);

  await page.getByTestId("tab-dough").click();
  await expect(page.getByTestId("output-batches-needed")).toBeVisible();
  await expect(page.getByTestId("output-trays-needed")).toBeVisible();
  // Wait for the live Dough projection instead of assuming it has settled
  // after an arbitrary delay following Start Run.
  await expect(page.getByTestId("btn-pause-dough-timers")).toBeVisible({
    timeout: 15_000,
  });

  // Drive the one-shot authoritative tray seed before deriving a manual
  // correction. A full tray seed can legitimately leave batches at zero.
  await advanceServerToFirstTrayTick(page);
  // The deterministic tick is issued outside the page. Reload to adopt its
  // canonical revision before sending the manager's next command.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-dough").waitFor({ state: "visible", timeout: 25_000 });
  await page.getByTestId("tab-dough").click();
  await observeDoughTimerControlEvents(page, runId);
  let seedObservation: {
    ready: boolean;
    form: { trays: number; batches: number };
    canonical: { traysOnLine?: number; batchesReady?: number } | null;
    recentTodaySyncResponses: Array<{ method: string; status: number }>;
  } = {
    ready: false,
    form: { trays: 0, batches: 0 },
    canonical: null,
    recentTodaySyncResponses: [],
  };
  try {
    await expect.poll(async () => {
    const trays = await readStepperValue(page, "input-traysOnLine");
    const batches = await readStepperValue(page, "input-batchesReady");
    const canonical = await readCanonicalDoughValues(page, runId);
    seedObservation = {
      ready: trays > 0
        && canonical?.traysOnLine === trays
        && canonical?.batchesReady === batches,
      form: { trays, batches },
      canonical,
      recentTodaySyncResponses: todaySyncResponses.slice(-6),
    };
      return seedObservation.ready;
    }, { timeout: 15_000 }).toBe(true);
  } catch (error) {
    await testInfo.attach("dough-seed-diagnostics.json", {
      body: JSON.stringify(seedObservation, null, 2),
      contentType: "application/json",
    });
    throw error;
  }
  const currentTrays = await readStepperValue(page, "input-traysOnLine");
  const currentBatches = await readStepperValue(page, "input-batchesReady");

  await page.screenshot({ path: testInfo.outputPath("dough-before-correction.png") });

  // Use the operator's decrement control. A typed target calculated before
  // an authoritative server tick can already equal the new displayed value,
  // which is not a manual edit and correctly starts no Dough timer pause.
  await page.getByTestId("btn-dec-traysOnLine").click();
  const correctedTrays = await readStepperValue(page, "input-traysOnLine");
  expect(correctedTrays).toBeLessThan(currentTrays);
  const correctedDough = {
    traysOnLine: correctedTrays,
    // The stepper clamps typed batch corrections to its supported maximum.
    batchesReady: currentBatches > 0 ? Math.max(0, Math.min(3, currentBatches - 1)) : 2,
  };
  const doughControlDiagnostics = await page.evaluate((targetRunId) => {
    const host = window as typeof window & { __doughTimerControlObservations?: unknown[] };
    let localControls: Record<string, Record<string, unknown>> = {};
    try {
      const parsed: unknown = JSON.parse(localStorage.getItem("run-calculator:dough-timer-controls") ?? "{}");
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        localControls = parsed as typeof localControls;
      }
    } catch {}
    const local = localControls[targetRunId];
    const visibleControlError = [...document.querySelectorAll<HTMLElement>('[role="alert"], [role="status"]')]
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => element.textContent?.trim() ?? "")
      .find((text) => /control is not confirmed|run action is still pending|could not be saved for delivery/i.test(text));
    return {
      events: host.__doughTimerControlObservations ?? [],
      localControlPresent: !!local,
      localControlPaused: Number(local?.pausedAt) > 0,
      visibleControlError: visibleControlError ?? null,
    };
  }, runId);
  await testInfo.attach("dough-timer-control-diagnostics.json", {
    body: JSON.stringify(doughControlDiagnostics, null, 2),
    contentType: "application/json",
  });
  await expect(page.getByTestId("dough-timers-paused-banner")).toBeVisible();
  // Each edit starts the same timed Dough-only pause. The second correction
  // becomes its final baseline.
  expect(correctedDough.batchesReady).not.toBe(currentBatches);
  await setNumberField(page, "input-batchesReady", String(correctedDough.batchesReady));
  await expect(page.getByTestId("input-batchesReady")).toHaveValue(String(correctedDough.batchesReady));
  // A full tray seed can satisfy the entire run, so derived needs may stay
  // zero despite both real counter corrections. Verify the corrected counters
  // and canonical state instead of requiring demand to change.
  await expect(page.getByTestId("dough-timers-paused-banner")).toBeVisible();
  await expect
    .poll(
      async () => readCanonicalDoughValues(page, runId),
      { timeout: 15_000, intervals: [100, 250, 500] },
    )
    .toMatchObject(correctedDough);
  const correctionAcceptedAt = Date.now();
  let completedCasesBefore: number;
  try {
    // Trigger the authoritative case tick immediately after the canonical
    // correction is adopted. The test server can advance the case clock, but
    // the client pause still uses real time and must remain active.
    completedCasesBefore = await advanceServerCaseWhileDoughPaused(page, runId);
  } catch (error) {
    const caseProgress = await readCanonicalCaseProgress(page, runId).catch(() => null);
    const visibleProgress = await page.evaluate(() => ({
      visibilityState: document.visibilityState,
      casesOnCurrentSkid: document.querySelector('[data-testid="text-casesOnCurrentSkid"]')?.textContent?.trim() ?? null,
      skidsCompleted: document.querySelector('[data-testid="text-skidsCompleted"]')?.textContent?.trim() ?? null,
      doughTimerControls: localStorage.getItem("run-calculator:dough-timer-controls"),
    })).catch(() => null);
    await testInfo.attach("packaging-progress-diagnostics.json", {
      body: JSON.stringify({
        caseProgress,
        visibleProgress,
        recentClientSyncWrites: syncWrites.slice(-12),
        recentTodaySyncResponses: todaySyncResponses.slice(-12),
      }, null, 2),
      contentType: "application/json",
    });
    throw error;
  }
  // The pause is a real tray cadence, not just a transient render state.
  await page.waitForTimeout(500);
  await expect(page.getByTestId("dough-timers-paused-banner")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("dough-correction-paused.png") });

  // Packaging must keep advancing while the Dough-specific timer is paused.
  // Its live counter is intentionally mounted on the Packaging tab, so observe
  // it there during the same Dough-only suppression window.
  await page.getByTestId("tab-packaging").click();
  const casesOnSkid = page.getByTestId("text-casesOnCurrentSkid");
  const skidsCompleted = page.getByTestId("text-skidsCompleted");
  await expect(casesOnSkid).toBeVisible();
  await expect
    .poll(
      async () =>
        parseVisibleNumber(await skidsCompleted.textContent()) * 10
        + parseVisibleNumber(await casesOnSkid.textContent()),
      {
        timeout: 5_000,
        intervals: [100, 250, 500],
        message: "Packaging should adopt its server case tick during the Dough-only pause",
      },
    )
    .toBeGreaterThan(completedCasesBefore);
  await page.getByTestId("tab-dough").click();

  // Wait for the correction's one-tray pause. Expiry should re-arm the Dough
  // timers, not apply elapsed time as a catch-up write.
  await expect.poll(async () => ({
    pausedBannerVisible: await page.getByTestId("dough-timers-paused-banner").isVisible().catch(() => false),
    pauseButtonVisible: await page.getByTestId("btn-pause-dough-timers").isVisible().catch(() => false),
  }), {
    timeout: MAX_TRAY_PAUSE_MS,
    intervals: [100, 250, 500],
    message: "the Dough timer should re-arm after the timed correction pause",
  }).toEqual({
    pausedBannerVisible: false,
    pauseButtonVisible: true,
  });
  await page.waitForTimeout(750);
  expect(await readStepperValue(page, "input-traysOnLine"))
    .toBeGreaterThanOrEqual(correctedDough.traysOnLine - 1);
  expect(await readStepperValue(page, "input-batchesReady"))
    .toBeGreaterThanOrEqual(correctedDough.batchesReady - 1);

  const postCorrectionDoughWrites = syncWrites.filter(
    (write) =>
      write.requestAt >= correctionAcceptedAt
      && (
        write.traysOnLine !== correctedDough.traysOnLine
        || write.batchesReady !== correctedDough.batchesReady
      ),
  );
  const firstPostCorrectionDoughWrite = postCorrectionDoughWrites[0];
  let previousWrite = correctedDough;
  for (const write of postCorrectionDoughWrites) {
    expect(
      write.traysOnLine,
      "each resumed tray write may advance one normal cadence, never catch up the hidden pause",
    ).toBeGreaterThanOrEqual(previousWrite.traysOnLine - 1);
    expect(write.traysOnLine).toBeLessThanOrEqual(previousWrite.traysOnLine);
    expect(
      write.batchesReady,
      "each resumed batch write may advance one normal cadence, never catch up the hidden pause",
    ).toBeGreaterThanOrEqual(previousWrite.batchesReady - 1);
    expect(write.batchesReady).toBeLessThanOrEqual(previousWrite.batchesReady);
    previousWrite = write;
  }
  const canonicalAfterResume = await readCanonicalDoughValues(page, runId);
  expect(canonicalAfterResume.traysOnLine)
    .toBeGreaterThanOrEqual(correctedDough.traysOnLine - 1);
  expect(canonicalAfterResume.batchesReady)
    .toBeGreaterThanOrEqual(correctedDough.batchesReady - 1);
  if (firstPostCorrectionDoughWrite) {
    expect(canonicalAfterResume).toMatchObject(previousWrite);
  }

  await page.screenshot({ path: testInfo.outputPath("dough-resumed-no-catch-up.png") });
  expect(browserErrors).toEqual([]);
});