/**
 * E2E: selecting a die applies compatible line defaults without overwriting
 * an explicit Press/Oven or Frontline split.
 *
 * This deliberately exercises the rendered Run form instead of testing the
 * resolver directly. The latter is covered by dieDefaults.test.ts; this test
 * protects the form wiring and the values visible in the controlled inputs.
 */

import { test, expect, type Page, type Request, type Response } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { cleanupTestUsers, requireIsolatedTestDatabase } from "./isolation";
import { signUpAndHandleOnboarding } from "./onboarding";

function uid(): string {
  return `e2edie${randomUUID().replace(/-/g, "").slice(0, 12)}`;
}

function localDate(): string {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

async function clearToday(): Promise<void> {
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("die tunnel daily-state fixture"),
  });
  try {
    await db.connect();
    await db.query("DELETE FROM daily_sync WHERE scope = 'live' AND date = $1", [localDate()]);
  } finally {
    await db.end().catch(() => {});
  }
}

const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "Welcome2Lucias!";
const testUsernames = new Set<string>();
const testDieTypes = new Map<"live" | "sandbox", Set<string>>();

test.beforeEach(clearToday);
test.afterEach(clearToday);

test.afterAll(async () => {
  if (!process.env.DATABASE_URL || testUsernames.size === 0) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    for (const [scope, ids] of testDieTypes) {
      await db.query(
        "DELETE FROM die_types WHERE scope = $1 AND id = ANY($2::text[])",
        [scope, [...ids]],
      );
    }
    await cleanupTestUsers(db, testUsernames);
  } finally {
    await db.end().catch(() => {});
  }
});

async function signUpAndDismissOnboarding(
  page: Page,
  username: string,
  password: string,
): Promise<void> {
  await signUpAndHandleOnboarding(page, username, password, {
    signupCode: SIGNUP_CODE,
    onboarding: {
      afterComplete: async (currentPage) => {
        await currentPage
          .locator('[data-state="open"][aria-hidden="true"]')
          .waitFor({ state: "detached", timeout: 5_000 })
          .catch(() => {});
      },
    },
  });
}

async function openRunForm(page: Page): Promise<void> {
  // The first account in an isolated lane is a manager and already has access
  // to line settings. Later accounts use the normal supervisor PIN flow.
  // A reload can render the default operator control before /api/me finishes,
  // so wait for the authenticated shell to settle before choosing a role path.
  await expect(page.getByTestId("app-loading")).toBeHidden();
  const managerAccount = page.getByRole("button", { name: "Manager account", exact: true });
  const mode = page.getByRole("button", { name: "Enter supervisor mode", exact: true });
  await expect(managerAccount.or(mode)).toBeVisible();
  if (!(await managerAccount.isVisible())) {
    await mode.click();
    await page.getByRole("heading", { name: "Supervisor Access" }).waitFor({ state: "visible" });
    await page.locator('input[type="password"]').fill("1234");
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(page.getByRole("button", { name: "Exit supervisor mode", exact: true }))
      .toBeVisible();
  }

  // Die selection and the line-setting inputs are part of the Run tab's
  // collapsed Line Setup section.
  await page.locator('[data-testid="tab-run"]').click();
  await page.locator("summary", { hasText: "Line Setup" }).click();
  await page.getByText("Die Type", { exact: true }).waitFor({ state: "visible" });
}

async function waitForCanonicalRunValues(
  page: Page,
  runId: string,
  expected: Record<string, number>,
): Promise<void> {
  await expect.poll(async () => {
    const response = await page.request.get(
      `/api/sync/today?today=${localDate()}`,
      { headers: { "cache-control": "no-cache" } },
    );
    if (!response.ok()) return false;
    const canonical = await response.json() as {
      dayState?: { runs?: Array<{ id?: string }> };
      runValues?: Record<string, Record<string, unknown>>;
    };
    return canonical.dayState?.runs?.some((run) => run.id === runId) === true
      && Object.entries(expected).every(([field, value]) =>
        canonical.runValues?.[runId]?.[field] === value,
      );
  }, {
    timeout: 25_000,
    message: "the selected run did not adopt its first canonical form values",
  }).toBe(true);
}

async function waitForSyncWritesToSettle(page: Page): Promise<void> {
  const syncStatus = page.getByTestId("sync-status-button");
  await expect(syncStatus).toHaveAttribute(
    "aria-label",
    "Sync status: Confirmed",
    { timeout: 25_000 },
  );
  await syncStatus.click();
  await expect(
    page.getByText("Pending writes", { exact: true })
      .locator("xpath=following-sibling::strong[1]"),
  ).toHaveText("0", { timeout: 25_000 });
  await syncStatus.click();
}

async function seedDieTypes(scope: "live" | "sandbox", names: string[]): Promise<void> {
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("die tunnel defaults fixture"),
  });
  try {
    await db.connect();
    const ids = testDieTypes.get(scope) ?? new Set<string>();
    for (const name of names) ids.add(name.toLowerCase());
    testDieTypes.set(scope, ids);
    for (const name of names) {
      await db.query(
        `INSERT INTO die_types (id, scope, name, created_at, updated_at)
         VALUES ($1, $2, $3, NOW(), NOW())
         ON CONFLICT (id, scope) DO UPDATE
           SET name = EXCLUDED.name, updated_at = NOW()`,
        [name.toLowerCase(), scope, name],
      );
    }
  } finally {
    await db.end().catch(() => {});
  }
}

test.describe("run-form die defaults and split timer", () => {
  test("fills 7-inch values, switches to 12-inch values, and preserves typed time", async ({
    page,
  }) => {
    const username = uid();
    testUsernames.add(username);
    await signUpAndDismissOnboarding(page, username, "TestPass123!");
    const identityResponse = await page.request.get("/api/me", {
      headers: { "cache-control": "no-cache" },
    });
    expect(identityResponse.ok()).toBe(true);
    const identity = await identityResponse.json() as { userId?: string; sandbox?: boolean };
    expect(identity.userId).toBeTruthy();
    // The fixture must match the authenticated user's scope; seed only after
    // sign-in so the test exercises the authenticated server pool. Use unique
    // labels so merged-away tombstones from another test cannot hide the
    // seeded picker options.
    const dieSuffix = username.slice(-8);
    const die7Name = `7" Dies ${dieSuffix}`;
    const die12Name = `12" ${dieSuffix}`;
    await seedDieTypes(identity.sandbox ? "sandbox" : "live", [die7Name, die12Name]);
    let authenticated = false;
    let reloadStarted = false;
    const authenticatedDieTypeRequests = new Set<Request>();
    const markAuthenticated = (response: Response) => {
      if (new URL(response.url()).pathname === "/api/me" && response.ok()) {
        authenticated = true;
      }
    };
    const trackAuthenticatedDieTypeRequest = (request: Request) => {
      if (
        authenticated
        && reloadStarted
        && request.method() === "GET"
        && new URL(request.url()).pathname === "/api/die-types"
      ) {
        authenticatedDieTypeRequests.add(request);
      }
    };
    page.on("response", markAuthenticated);
    page.on("request", trackAuthenticatedDieTypeRequest);
    const appDieTypesResponsePromise = page.waitForResponse(
      (response) => authenticatedDieTypeRequests.delete(response.request()),
      { timeout: 25_000 },
    );
    let appDieTypesResponse: Response;
    try {
      reloadStarted = true;
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
      appDieTypesResponse = await appDieTypesResponsePromise;
    } finally {
      page.off("response", markAuthenticated);
      page.off("request", trackAuthenticatedDieTypeRequest);
    }
    expect(appDieTypesResponse.ok()).toBe(true);
    const dieTypesBody = await appDieTypesResponse.json() as { names?: unknown };
    expect(dieTypesBody.names).toEqual(expect.arrayContaining([die7Name, die12Name]));
    await openRunForm(page);

    const pressOven = page.getByLabel("Press / Oven transit (min)");
    const frontline = page.getByLabel("Frontline transit (min)");
    const packaging = page.getByLabel("Wrapper / Packaging transit (min)");
    const die7 = page.getByRole("button", { name: die7Name, exact: true });
    const die12 = page.getByRole("button", { name: die12Name, exact: true });

    await expect(die7).toBeVisible({ timeout: 15_000 });
    await die7.click();
    await expect(pressOven).toHaveValue("1.75");
    await expect(frontline).toHaveValue("1.75");
    await expect(packaging).toHaveValue("3");

    await die12.click();
    await expect(pressOven).toHaveValue("1");
    await expect(frontline).toHaveValue("1");
    await expect(packaging).toHaveValue("2");

    // An explicitly edited split remains operator-owned across die changes;
    // applying a legacy die default must not collapse it back to one combined
    // pre-tunnel value.
    await pressOven.fill("4.8");
    await pressOven.press("Tab");
    await expect(pressOven).toHaveValue("4.8");
    await die7.click();
    await expect(pressOven).toHaveValue("4.8");
    await expect(frontline).toHaveValue("1");
    await expect(packaging).toHaveValue("3");
    await expect(page.locator('[data-testid="line-transit-total"]')).toContainText("Press / Oven carries pairs");
  });

  test("keeps the split through a paired run, pause/resume, reload, and an independent browser", async ({
    page, browser,
  }) => {
    // This scenario exercises several saves, a lifecycle transition, viewport
    // changes, reload, and a second browser. Reserve time for the full journey
    // on shared hosted runners without changing its per-step assertions.
    test.setTimeout(120_000);
    const username = uid();
    testUsernames.add(username);
    await signUpAndDismissOnboarding(page, username, "TestPass123!");
    await openRunForm(page);
    // Use the selected run's real editing/save path. Replacing a daily_sync row
    // behind a connected client can leave a different blank run selected.
    await page.getByRole("button", { name: "Dough", exact: true }).click();
    await page.getByTestId("input-casesNeeded").fill("50");
    const runId = await page.getByTestId("run-identity").getAttribute("data-run-id");
    if (!runId) throw new Error("Selected run identity is missing");
    const syncWriteEvidence: Array<Record<string, unknown>> = [];
    const syncResponseEvidence: Promise<void>[] = [];
    const recordSyncWrite = (entry: Record<string, unknown>) => {
      syncWriteEvidence.push(entry);
      if (syncWriteEvidence.length > 40) syncWriteEvidence.shift();
    };
    const pickTransitValues = (value: unknown) => {
      if (!value || typeof value !== "object") return null;
      const record = value as Record<string, unknown>;
      return {
        pressOvenMin: record.pressOvenMin ?? null,
        frontlineMin: record.frontlineMin ?? null,
      };
    };
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname !== "/api/sync/today" || request.method() !== "PUT") return;
      try {
        const body = request.postDataJSON() as {
          payload?: {
            runValues?: Record<string, unknown>;
            runValuesUpdatedAt?: Record<string, unknown>;
          };
        };
        const runValues = body.payload?.runValues?.[runId];
        if (!runValues || typeof runValues !== "object") return;
        recordSyncWrite({
          kind: "request",
          values: pickTransitValues(runValues),
          updatedAt: body.payload?.runValuesUpdatedAt?.[runId] ?? null,
        });
      } catch {
        recordSyncWrite({ kind: "request", parseFailed: true });
      }
    });
    page.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname !== "/api/sync/today" || response.request().method() !== "PUT") return;
      syncResponseEvidence.push((async () => {
        let values: ReturnType<typeof pickTransitValues> = null;
        try {
          const body = await response.json() as {
            data?: { runValues?: Record<string, unknown> };
          };
          values = pickTransitValues(body.data?.runValues?.[runId]);
        } catch {
          // Keep only the response status when a write has no JSON body.
        }
        recordSyncWrite({
          kind: "response",
          status: response.status(),
          syncResponse: await response.headerValue("x-sync-response"),
          convergence: await response.headerValue("x-sync-convergence"),
          values,
        });
      })());
    });
    // The first edit creates the server record for a fresh blank run. Wait for
    // the server row and its client receipt before the remaining setup edits
    // can see a stale seed frame.
    await waitForCanonicalRunValues(page, runId, { casesNeeded: 50 });
    await waitForSyncWritesToSettle(page);
    await page.getByRole("spinbutton", { name: "Crusts Per Cycle", exact: true }).fill("2");
    await page.getByRole("spinbutton", { name: "Cycle Speed (cyc/min)", exact: true }).fill("10");
    await page.getByRole("spinbutton", { name: "Speed Adjustment", exact: true }).fill("1");
    await page.getByRole("spinbutton", { name: "Freeze tunnel time (min)", exact: true }).fill("10");
    const pizzasPerCase = page.getByRole("spinbutton", { name: "Pizzas Per Case", exact: true });
    await pizzasPerCase.fill("12");
    await page.getByRole("spinbutton", { name: "Cases Per Skid", exact: true }).fill("10");
    await waitForSyncWritesToSettle(page);

    const pressOven = page.getByLabel("Press / Oven transit (min)");
    const frontline = page.getByLabel("Frontline transit (min)");
    await pressOven.fill("0.1");
    await expect(pressOven).toHaveValue("0.1");
    // Split the two edits at the same canonical boundary used for the initial
    // run setup. Otherwise a response for the first half can arrive while the
    // second half is still only in the rendered input and reset it before the
    // autosave watch has captured it.
    await expect.poll(() => syncWriteEvidence.some((entry) =>
      entry.kind === "response"
      && (entry.values as { pressOvenMin?: number } | null)?.pressOvenMin === 0.1
    )).toBe(true);
    await frontline.fill("0.1");
    try {
      await expect(frontline).toHaveValue("0.1");
    } catch (error) {
      await Promise.all(syncResponseEvidence);
      const localState = await page.evaluate((id) => {
        const read = (key: string): Record<string, unknown> => {
          try {
            return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
          } catch {
            return {};
          }
        };
        try {
          const values = read(`run-calc-run-${id}`);
          const fieldVersionsByRun = read("run-calc-runvalues-field-versions");
          const fieldVersions = fieldVersionsByRun[id] as Record<string, unknown> | undefined;
          const pendingByRun = read(`run-calc-runvalues-local-edits:${id}`);
          return {
            values: {
              pressOvenMin: values.pressOvenMin ?? null,
              frontlineMin: values.frontlineMin ?? null,
            },
            fieldVersions: fieldVersions ? {
              pressOvenMin: fieldVersions.pressOvenMin ?? null,
              frontlineMin: fieldVersions.frontlineMin ?? null,
            } : null,
            pendingFields: {
              pressOvenMin: pendingByRun.pressOvenMin ?? null,
              frontlineMin: pendingByRun.frontlineMin ?? null,
            },
            updatedAt: read("run-calc-runvalues-updated")[id] ?? null,
          };
        } catch {
          return null;
        }
      }, runId);
      const evidence = {
        visibleValues: {
          pressOvenMin: await pressOven.inputValue().catch(() => null),
          frontlineMin: await frontline.inputValue().catch(() => null),
        },
        localState,
        syncStatus: await page.getByTestId("sync-status-button")
          .getAttribute("aria-label").catch(() => null),
        syncWriteEvidence,
      };
      console.error("Die tunnel input revert evidence:", JSON.stringify(evidence));
      await test.info().attach("die-tunnel-input-revert-evidence.json", {
        body: JSON.stringify(evidence, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    await frontline.blur();
    let lastServerEvidence: Record<string, unknown> | null = null;
    try {
      await expect.poll(async () => {
        const response = await page.request.get(`/api/sync/today?today=${localDate()}`);
        if (!response.ok()) {
          lastServerEvidence = { status: response.status(), unavailable: true };
          return false;
        }
        const saved = await response.json() as {
          currentRunId?: string;
          dayState?: { currentRunId?: string; runs?: Array<{ id?: string }> };
          runValues?: Record<string, Record<string, unknown>>;
        };
        // Bind to the rendered owner, not server currentIndex or another
        // project run with coincidentally equal settings.
        const value = saved.runValues?.[runId];
        lastServerEvidence = {
          status: response.status(),
          currentRunId: saved.currentRunId ?? saved.dayState?.currentRunId,
          runIds: saved.dayState?.runs?.map((run) => run.id).filter(Boolean),
          values: value ? {
            casesNeeded: value.casesNeeded,
            crustsPerCycle: value.crustsPerCycle,
            cycleSpeed: value.cycleSpeed,
            pizzasPerCase: value.pizzasPerCase,
            pressOvenMin: value.pressOvenMin,
            frontlineMin: value.frontlineMin,
          } : null,
        };
        if (!value || value.casesNeeded !== 50 || value.crustsPerCycle !== 2 ||
          value.cycleSpeed !== 10 || value.pizzasPerCase !== 12 ||
          value.pressOvenMin !== 0.1 || value.frontlineMin !== 0.1) return false;
        return true;
      }, { timeout: 20_000 }).toBe(true);
    } catch (error) {
      await Promise.all(syncResponseEvidence);
      const localEvidence = await page.evaluate((id) => {
        const read = (key: string): Record<string, unknown> => {
          try {
            return JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
          } catch {
            return {};
          }
        };
        const day = read("run-calc-day");
        const values = read(`run-calc-run-${id}`);
        const selected = day.runs && Array.isArray(day.runs)
          ? day.runs[Number(day.currentIndex)] as { id?: string } | undefined
          : undefined;
        const pick = (source: Record<string, unknown>) => ({
          casesNeeded: source.casesNeeded,
          crustsPerCycle: source.crustsPerCycle,
          cycleSpeed: source.cycleSpeed,
          pizzasPerCase: source.pizzasPerCase,
          pressOvenMin: source.pressOvenMin,
          frontlineMin: source.frontlineMin,
        });
        return {
          requestedRunId: id,
          selectedRunId: selected?.id,
          localValues: pick(values),
          localStamp: read("run-calc-runvalues-updated")[id],
          fieldVersions: (() => {
            const versions = read("run-calc-runvalues-field-versions")[id] as
              Record<string, unknown> | undefined;
            return versions ? {
              pressOvenMin: versions.pressOvenMin,
              frontlineMin: versions.frontlineMin,
            } : null;
          })(),
          pendingFields: (() => {
            const edits = read(`run-calc-runvalues-local-edits:${id}`);
            return {
              pressOvenMin: edits.pressOvenMin ?? null,
              frontlineMin: edits.frontlineMin ?? null,
            };
          })(),
          syncStatus: document.querySelector('[data-testid="sync-status-button"]')
            ?.getAttribute("aria-label"),
        };
      }, runId);
      const formEvidence = {
        pressOvenMin: await pressOven.inputValue().catch(() => null),
        frontlineMin: await frontline.inputValue().catch(() => null),
      };
      const failureEvidence = {
        lastServerEvidence,
        localEvidence,
        formEvidence,
        syncWriteEvidence,
      };
      console.error("Die tunnel save sync evidence:", JSON.stringify(failureEvidence));
      await test.info().attach("die-tunnel-save-evidence.json", {
        body: JSON.stringify(failureEvidence, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    await expect(pizzasPerCase).toHaveValue("12");
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 960 },
    ]) {
      await page.setViewportSize(viewport);
      for (const input of [pressOven, frontline]) {
        await input.scrollIntoViewIfNeeded();
        const box = await input.boundingBox();
        expect(box).not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
      }
    }
    await expect(page.locator('[data-testid="line-transit-total"]'))
      .toContainText(/Press \/ Oven carries pairs.*Frontline carries single pizzas/);

    await expect(page.getByTestId("operational-state-badge")).toHaveText(
      "Confirmed server baseline",
      { timeout: 25_000 },
    );
    await page.getByTestId("button-start-run").click();
    const pauseButton = page.getByRole("button", { name: /pause run/i });
    await pauseButton.waitFor({ state: "visible", timeout: 10_000 });
    const phases = page.getByTestId("line-phase-strip");
    const pressRow = phases.getByText(/Press \/ Oven/);
    const frontlineFillRow = phases.getByText(/Frontline — filling →/);
    await expect(pressRow).toBeVisible({ timeout: 10_000 });
    await expect(frontlineFillRow).toBeVisible({ timeout: 10_000 });
    // Pause after this section is full; a just-arrived partial fill can have a
    // drain window shorter than browser polling, which belongs in unit tests.
    await expect(frontlineFillRow).toBeHidden({ timeout: 10_000 });

    await pauseButton.click();
    await expect(page.getByTestId("pause-tunnel-decision")).toBeVisible();
    const pauseChoice = page.getByTestId("pause-stop-tunnel-yes");
    await pauseChoice.scrollIntoViewIfNeeded();
    await pauseChoice.click({ timeout: 4_000 });
    await expect(page.getByTestId("resume-run")).toBeVisible();
    await expect(phases.getByText(/Frontline — draining/)).toBeVisible({ timeout: 10_000 });
    await expect(phases.getByText(/Freeze Tunnel — stopped/)).toBeVisible({ timeout: 20_000 });

    const today = localDate();
    const snapshot = async () => {
      const response = await page.request.get(`/api/sync/today?today=${today}`);
      expect(response.ok()).toBe(true);
      return response.json() as Promise<{
        runValues?: Record<string, Record<string, number>>;
      }>;
    };
    const beforeReload = await snapshot();
    expect(beforeReload.runValues?.[runId]).toMatchObject({
      pressOvenMin: 0.1,
      frontlineMin: 0.1,
    });
    const completedBeforeReload = beforeReload.runValues?.[runId]?.casesOnCurrentSkid ?? 0;

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(phases.getByText(/Press \/ Oven/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByLabel("Press / Oven transit (min)")).toHaveValue("0.1");
    await expect(page.getByLabel("Frontline transit (min)")).toHaveValue("0.1");
    for (const viewport of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1024, height: 768 },
      { width: 1440, height: 960 },
    ]) {
      await page.setViewportSize(viewport);
      await phases.scrollIntoViewIfNeeded();
      const box = await phases.boundingBox();
      expect(box).not.toBeNull();
      expect(box!.x).toBeGreaterThanOrEqual(0);
      expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 1);
      await page.getByTestId("tab-frontline").click();
      const compact = page.getByTestId("compact-run-strip");
      // The compact summary intentionally selects the relevant non-empty
      // section, not every row. Upstream sections are empty after this drain.
      await expect(compact).toContainText("Freeze Tunnel — stopped");
      const compactBox = await compact.boundingBox();
      expect(compactBox).not.toBeNull();
      expect(compactBox!.x).toBeGreaterThanOrEqual(0);
      expect(compactBox!.x + compactBox!.width).toBeLessThanOrEqual(viewport.width + 1);
      await page.getByTestId("tab-run").click();
    }
    await test.info().attach("reloaded-four-section-timer", {
      body: await phases.screenshot(),
      contentType: "image/png",
    });

    // Same authenticated actor, independent browser storage and sync lifecycle.
    // Copy cookies only, never the original context's localStorage.
    const peerContext = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      storageState: { cookies: await page.context().cookies(), origins: [] },
    });
    const secondTab = await peerContext.newPage();
    try {
      await secondTab.goto("/", { waitUntil: "domcontentloaded" });
      await secondTab.locator('[title^="Transport connected · "]').waitFor({ state: "visible", timeout: 20_000 });
      // Selection is device-local: a cold browser may initially select its
      // pending blank run. Select the same canonical run through normal UI.
      const peerResponse = await secondTab.request.get(`/api/sync/today?today=${today}`);
      expect(peerResponse.ok()).toBe(true);
      const peerDocument = await peerResponse.json();
      const peerIndex = peerDocument.dayState.runs.findIndex((run: { id: string }) => run.id === runId);
      expect(peerIndex).toBeGreaterThanOrEqual(0);
      // A cold client can have its own blank selected before that blank has
      // reached the server. Server run count cannot decide whether to switch.
      if (await secondTab.getByTestId("run-identity").getAttribute("data-run-id") !== runId) {
        await secondTab.getByRole("button", { name: `Select run ${peerIndex + 1}`, exact: true }).click();
      }
      await expect(secondTab.getByTestId("run-identity")).toHaveAttribute("data-run-id", runId);
      await expect(secondTab.getByText("Confirmed server baseline", { exact: true }))
        .toBeVisible({ timeout: 20_000 });
      const peerPhases = secondTab.getByTestId("line-phase-strip");
      await expect(peerPhases.getByText(/Press \/ Oven/)).toBeVisible({ timeout: 20_000 });
      await expect(peerPhases.getByText(/Frontline/)).toBeVisible();
      await expect(secondTab.getByLabel("Press / Oven transit (min)")).toHaveValue("0.1");
      await expect(secondTab.getByLabel("Frontline transit (min)")).toHaveValue("0.1");
      await expect(secondTab.getByTestId("resume-run")).toBeVisible();
      const afterReload = await snapshot();
      expect(afterReload.runValues?.[runId]?.casesOnCurrentSkid ?? 0)
        .toBe(completedBeforeReload);
      expect(afterReload.runValues?.[runId]).toMatchObject({
        pressOvenMin: 0.1,
        frontlineMin: 0.1,
      });
      // Compare counters while safely paused, not after legitimate running
      // production could have advanced. Then prove resume propagates to peer.
      await page.getByTestId("resume-run").click();
      await expect(pauseButton).toBeVisible({ timeout: 10_000 });
      await expect(secondTab.getByRole("button", { name: /pause run/i })).toBeVisible({ timeout: 20_000 });
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(pauseButton).toBeVisible({ timeout: 20_000 });
      await expect(page.getByLabel("Press / Oven transit (min)")).toHaveValue("0.1");
      await expect(page.getByLabel("Frontline transit (min)")).toHaveValue("0.1");
    } finally {
      await peerContext.close();
    }
  });
});
