/**
 * E2E: the manager's real Inventory tab surfaces warehouse transfer coverage.
 *
 * The fixture is deliberately database-backed for inventory/catalog state and
 * local-storage-backed for the disposable run plan. This keeps the browser
 * journey on the same data paths used by production without relying on shared
 * factory data.
 */

import { expect, test, type APIRequestContext, type Page, type Request } from "@playwright/test";
import { Client } from "pg";
import { attachVisualEvidence } from "./captureVisualEvidence";
import {
  AuthorizedBrowserFixtures,
  DEFAULT_MANAGER_CAPABILITIES,
  cleanupTestUsers,
  requireIsolatedTestDatabase,
  uniqueTestId,
} from "./isolation";
import { captureNavigationPageErrors } from "./breakPlanningEvidence";
import { DEFAULT_VALUES } from "../src/types";
import {
  trackPageErrorsWithReloadProof,
  verifyReloadDiagnostics,
} from "./reload-diagnostic-proof.mjs";

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const API_BASE =
  process.env.PLAYWRIGHT_BASE_URL ?? `https://${process.env.REPLIT_DEV_DOMAIN}`;
const testUsernames = new Set<string>();

function trackPendingApiRequests(page: Page): () => Array<{
  method: string;
  path: string;
  elapsedMs: number;
}> {
  const pending = new Map<Request, {
    method: string;
    path: string;
    startedAt: number;
  }>();
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (!url.pathname.startsWith("/api/")) return;
    pending.set(request, {
      method: request.method(),
      path: url.pathname,
      startedAt: performance.now(),
    });
  });
  const finish = (request: Request) => pending.delete(request);
  page.on("requestfinished", finish);
  page.on("requestfailed", finish);
  return () => [...pending.values()].slice(0, 30).map((request) => ({
    method: request.method,
    path: request.path,
    elapsedMs: Math.max(0, Math.round(performance.now() - request.startedAt)),
  }));
}

/**
 * This two-page test verifies cross-device staging through the real sync
 * stream. The failed WebKit run showed six same-origin SSE requests staying
 * open while staging PUTs waited; keep unrelated inventory streams quiet.
 */
async function keepInventoryEventStreamsQuiet(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const NativeEventSource = window.EventSource;
    const quietEventSource = (
      url: string | URL,
      init?: EventSourceInit,
    ): EventSource => {
      const source = new EventTarget() as unknown as EventSource & {
        onopen: ((event: Event) => void) | null;
        onmessage: ((event: MessageEvent) => void) | null;
        onerror: ((event: Event) => void) | null;
      };
      let readyState = EventSource.OPEN;
      Object.defineProperties(source, {
        CONNECTING: { value: EventSource.CONNECTING },
        OPEN: { value: EventSource.OPEN },
        CLOSED: { value: EventSource.CLOSED },
        readyState: { get: () => readyState },
        url: { value: new URL(url, location.href).href },
        withCredentials: { value: Boolean(init?.withCredentials) },
      });
      source.onopen = null;
      source.onmessage = null;
      source.onerror = null;
      source.close = () => { readyState = EventSource.CLOSED; };
      queueMicrotask(() => {
        if (readyState !== EventSource.OPEN) return;
        const event = new Event("open");
        source.dispatchEvent(event);
        source.onopen?.(event);
      });
      return source;
    };
    window.EventSource = new Proxy(NativeEventSource, {
      construct(target, args) {
        const [url, init] = args as [string | URL, EventSourceInit?];
        if (new URL(url, location.href).pathname === "/api/inventory/events") {
          return quietEventSource(url, init);
        }
        return Reflect.construct(target, args);
      },
    });
  });
}

const fixture = {
  ingredientId: uniqueTestId("warehouse_ingredient"),
  ingredientName: `Warehouse E2E Cheese ${uniqueTestId("name")}`,
  itemKey: "",
  itemName: "",
  locationName: `Warehouse E2E Overflow ${uniqueTestId("location")}`,
  itemId: 0,
  locationId: 0,
  onsiteId: 0,
};
fixture.itemKey = `ingredient:${fixture.ingredientName}:lbs`;
fixture.itemName = `Warehouse E2E Product ${uniqueTestId("product")}`;

async function createManager(
  request: APIRequestContext,
  db: Client,
  username: string,
): Promise<string> {
  const response = await request.post(`${API_BASE}/api/auth/sign-up`, {
    headers: { "Content-Type": "application/json" },
    data: { username, password: PASSWORD, accessCode: SIGNUP_CODE },
  });
  expect(response.ok(), `sign-up failed: ${response.status()}`).toBe(true);
  const { token } = await response.json() as { token: string };

  const user = await db.query<{ id: string }>(
    "SELECT id FROM users WHERE username = $1",
    [username],
  );
  expect(user.rows).toHaveLength(1);
  await db.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'manager')
     ON CONFLICT (user_id) DO UPDATE SET role = 'manager'`,
    [user.rows[0].id],
  );
  await db.query(
    "UPDATE roles SET capabilities = $1::jsonb WHERE name = 'manager'",
    [
      JSON.stringify(DEFAULT_MANAGER_CAPABILITIES),
    ],
  );
  await db.query("UPDATE users SET onboarding_seen = true WHERE id = $1", [
    user.rows[0].id,
  ]);
  return token;
}

async function createStaff(
  request: APIRequestContext,
  db: Client,
  username: string,
): Promise<string> {
  const response = await request.post(`${API_BASE}/api/auth/sign-up`, {
    headers: { "Content-Type": "application/json" },
    data: { username, password: PASSWORD, accessCode: SIGNUP_CODE },
  });
  expect(response.ok(), `sign-up failed: ${response.status()}`).toBe(true);
  const { token } = await response.json() as { token: string };

  const user = await db.query<{ id: string }>(
    "SELECT id FROM users WHERE username = $1",
    [username],
  );
  expect(user.rows).toHaveLength(1);
  // QC Operators may receive stock but cannot manage inventory or adjust/transfer it.
  await db.query(
    `INSERT INTO user_roles (user_id, role) VALUES ($1, 'qc-operator')
     ON CONFLICT (user_id) DO UPDATE SET role = 'qc-operator'`,
    [user.rows[0].id],
  );
  await db.query("UPDATE users SET onboarding_seen = true WHERE id = $1", [
    user.rows[0].id,
  ]);
  return token;
}

async function openAuthenticated(page: Page, token: string): Promise<void> {
  await page.context().addCookies([{ name: "rc_auth", value: token, url: API_BASE }]);
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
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

async function readSyncDatabaseWaitEvidence(): Promise<
  | {
      available: true;
      sessions: Array<{
        state: string | null;
        waitEventType: string | null;
        waitEvent: string | null;
        activeMs: number | null;
        blockerCount: number;
      }>;
    }
  | { available: false; reason: string }
> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return { available: false, reason: "database URL unavailable" };
  const db = new Client({
    connectionString,
    connectionTimeoutMillis: 2_000,
    query_timeout: 2_000,
  });
  try {
    await db.connect();
    const result = await db.query<{
      state: string | null;
      wait_event_type: string | null;
      wait_event: string | null;
      active_ms: number | null;
      blocker_count: number;
    }>(`
      SELECT state, wait_event_type, wait_event,
        CASE WHEN state = 'active' AND query_start IS NOT NULL
          THEN GREATEST(0, FLOOR(EXTRACT(EPOCH FROM clock_timestamp() - query_start) * 1000))::int
          ELSE NULL
        END AS active_ms,
        CARDINALITY(pg_blocking_pids(pid))::int AS blocker_count
      FROM pg_stat_activity
      WHERE datname = current_database()
        AND pid <> pg_backend_pid()
      ORDER BY CASE WHEN state = 'active' THEN 0 ELSE 1 END, query_start NULLS LAST
      LIMIT 24
    `);
    return {
      available: true,
      sessions: result.rows.map((row) => ({
        state: row.state,
        waitEventType: row.wait_event_type,
        waitEvent: row.wait_event,
        activeMs: row.active_ms,
        blockerCount: row.blocker_count,
      })),
    };
  } catch (error) {
    return {
      available: false,
      reason: error instanceof Error ? error.name : "query failed",
    };
  } finally {
    await db.end().catch(() => {});
  }
}

async function openInventory(page: Page, expectCoverage = true): Promise<void> {
  await page.locator('button[title="More"]').click();
  await page.getByRole("menuitem", { name: "Inventory", exact: true }).click();
  if (expectCoverage) {
    await expect(page.getByTestId("warehouse-coverage")).toBeVisible();
  }
}

/**
 * Keeps this device's edits from reaching the server, so the live stream keeps
 * delivering totals computed from the values before the edit.
 */
async function holdSyncWrites(page: Page): Promise<() => Promise<void>> {
  const pattern = "**/api/sync/**";
  await page.route(pattern, (route) =>
    route.request().method() === "GET" ? route.continue() : route.abort());
  return () => page.unroute(pattern);
}

async function seedRun(page: Page, runId: string): Promise<void> {
  const date = localDate();
  const seededAt = Date.now();
  const values = {
    ...DEFAULT_VALUES,
    casesNeeded: 1,
    pizzasPerCase: 10,
    app1Type: fixture.ingredientName,
    app1OzPerPizza: 1,
  };
  await authorizedFixtures.seedCanonicalTodaySnapshot({
    token: managerToken,
    senderId: uniqueTestId("warehouse-coverage-seed"),
    date,
    payload: {
      syncVersion: 1,
      completeness: "complete",
      dayState: {
        date,
        runs: [{
          id: runId,
          brand: "Warehouse E2E",
          flavor: "Coverage",
          casesNeeded: 1,
        }],
        currentIndex: 0,
        resetAt: 0,
      },
      runValues: { [runId]: values },
      runValuesUpdatedAt: { [runId]: seededAt },
    },
  });
  await page.addInitScript(
    ({ id, date, seededAt, values }) => {
      if (sessionStorage.getItem("warehouse-coverage-seed-applied") === "1") return;
      sessionStorage.setItem("warehouse-coverage-seed-applied", "1");
      localStorage.setItem(`run-calc-run-${id}`, JSON.stringify(values));
      localStorage.setItem(
        "run-calc-day",
        JSON.stringify({
          date,
          runs: [{
            id,
            brand: "Warehouse E2E",
            flavor: "Coverage",
            casesNeeded: 1,
          }],
          runValues: { [id]: values },
          runValuesUpdatedAt: { [id]: seededAt },
          currentIndex: 0,
          resetAt: 0,
        }),
      );
    },
    { id: runId, date, seededAt, values },
  );
}

type SwitchoverFixture = {
  date: string;
  runId: string;
  nextRunId: string;
};

function localDate(): string {
  const now = new Date();
  return [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
}

async function seedRunningSwitchoverRun(
  _request: APIRequestContext,
  token: string,
  runId: string,
  nextRunId: string,
): Promise<SwitchoverFixture> {
  const date = localDate();
  const seedStamp = Date.now();
  const values = {
    casesNeeded: 200,
    pizzasPerCase: 12,
    casesPerSkid: 20,
    skidsCompleted: 9,
    casesOnCurrentSkid: 8,
    crustsPerCycle: 10,
    cycleSpeed: 1,
    speedAdjustment: 1,
    freezerTime: 10,
    app1Type: "",
    app2Type: "",
    app3Type: "",
    app4Type: "",
    pep1Type: "",
    pep2Type: "",
    pep1TypeB: "",
    pep2TypeB: "",
    doughballsPerTray: 12,
  };
  const payload = {
    dayState: {
      date,
      runs: [
        {
          id: runId,
          brand: "Warehouse E2E",
          flavor: "Switchover",
          startedAt: seedStamp,
          metaUpdatedAt: seedStamp,
        },
        {
          id: nextRunId,
          brand: "Next Brand",
          flavor: "Next Flavor",
          metaUpdatedAt: seedStamp,
        },
      ],
      currentIndex: 0,
      currentRunId: runId,
      resetAt: 0,
    },
    runValues: {
      [runId]: values,
      [nextRunId]: {
        casesNeeded: 100,
        pizzasPerCase: 12,
        casesPerSkid: 20,
        app1Type: "",
        app2Type: "",
        app3Type: "",
        app4Type: "",
        pep1Type: "",
        pep2Type: "",
        pep1TypeB: "",
        pep2TypeB: "",
      },
    },
    runValuesUpdatedAt: {
      [runId]: seedStamp,
      [nextRunId]: seedStamp,
    },
  };

  const db = new Client({ connectionString: requireIsolatedTestDatabase("Warehouse switchover fixture") });
  try {
    await db.connect();
    await db.query(
      "DELETE FROM daily_sync WHERE date = $1 AND scope = 'live'",
      [date],
    );
  } finally {
    await db.end().catch(() => {});
  }

  // Started/counter facts are server-owned. Initialize this disposable
  // canonical snapshot through the existing isolated-fixture boundary, not
  // an ordinary client PUT that must continue rejecting operational facts.
  await authorizedFixtures.seedCanonicalTodaySnapshot({
    token,
    senderId: uniqueTestId("warehouse-switchover-seed"),
    date,
    payload,
  });

  return { date, runId, nextRunId };
}

async function removeSwitchoverFixture(fixture: SwitchoverFixture): Promise<void> {
  const db = new Client({ connectionString: requireIsolatedTestDatabase("remove Warehouse switchover fixture") });
  try {
    await db.connect();
    await db.query(
      `UPDATE daily_sync
       SET data = jsonb_set(
         jsonb_set(
           data,
           '{dayState,runs}',
           COALESCE((
             SELECT jsonb_agg(run)
             FROM jsonb_array_elements(COALESCE(data->'dayState'->'runs', '[]'::jsonb)) AS run
             WHERE run->>'id' NOT IN ($1, $2)
           ), '[]'::jsonb)
         ),
         '{runValues}',
         COALESCE((
           SELECT jsonb_object_agg(key, value)
           FROM jsonb_each(COALESCE(data->'runValues', '{}'::jsonb))
           WHERE key NOT IN ($1, $2)
         ), '{}'::jsonb)
       )
       WHERE date = $3 AND scope = 'live'`,
      [fixture.runId, fixture.nextRunId, fixture.date],
    );
  } finally {
    await db.end().catch(() => {});
  }
}

async function seedInventory(db: Client): Promise<void> {
  const onsite = await db.query<{ id: number }>(
    "SELECT id FROM inventory_locations WHERE scope = 'live' AND is_onsite = true ORDER BY id LIMIT 1",
  );
  if (onsite.rows.length === 0) {
    const created = await db.query<{ id: number }>(
      `INSERT INTO inventory_locations (scope, name, is_onsite)
       VALUES ('live', 'Onsite (Line)', true) RETURNING id`,
    );
    fixture.onsiteId = created.rows[0].id;
  } else {
    fixture.onsiteId = onsite.rows[0].id;
  }

  const location = await db.query<{ id: number }>(
    `INSERT INTO inventory_locations (scope, name, is_onsite)
     VALUES ('live', $1, false) RETURNING id`,
    [fixture.locationName],
  );
  fixture.locationId = location.rows[0].id;

  const ingredient = await db.query(
    `INSERT INTO ingredients (id, scope, name, categories)
     VALUES ($1, 'live', $2, $3::jsonb)`,
    [fixture.ingredientId, fixture.ingredientName, JSON.stringify(["general"])],
  );
  expect(ingredient.rowCount).toBe(1);

  const item = await db.query<{ id: number }>(
    `INSERT INTO inventory_items
       (scope, key, category, name, unit, production_ingredient_id, conversion_factor)
     VALUES ('live', $1, 'ingredient', $2, 'lbs', $3, 10)
     RETURNING id`,
    [fixture.itemKey, fixture.itemName, fixture.ingredientId],
  );
  fixture.itemId = item.rows[0].id;

  // One unit offsite = 10 production lbs; demand is 10 lbs and onsite starts
  // empty, so the UI should cap the guidance at the exact shortfall.
  await db.query(
    `INSERT INTO inventory_lots
       (scope, item_id, location_id, qty_received, qty_remaining)
     VALUES
       ('live', $1, $2, 0.9, 0.9),
       ('live', $1, $3, 0, 0)`,
    [fixture.itemId, fixture.locationId, fixture.onsiteId],
  );
}

async function cleanupInventory(db: Client): Promise<void> {
  if (fixture.itemId) {
    await db.query("DELETE FROM inventory_items WHERE id = $1", [fixture.itemId]);
  }
  if (fixture.ingredientId) {
    await db.query(
      "DELETE FROM ingredients WHERE id = $1 AND scope = 'live'",
      [fixture.ingredientId],
    );
  }
  if (fixture.locationId) {
    await db.query("DELETE FROM inventory_locations WHERE id = $1", [fixture.locationId]);
  }
}

const managerUsername = uniqueTestId("warehouse_manager");
const staffUsername = uniqueTestId("warehouse_staff");
let managerToken = "";
let staffToken = "";
let authorizedFixtures: AuthorizedBrowserFixtures;

test.beforeAll(async ({ request, playwright }) => {
  await requireIsolatedTestDatabase("warehouse coverage browser check");
  authorizedFixtures = await AuthorizedBrowserFixtures.create(playwright, API_BASE, SIGNUP_CODE);
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    testUsernames.add(managerUsername);
    testUsernames.add(staffUsername);
    managerToken = await createManager(request, db, managerUsername);
    staffToken = await createStaff(request, db, staffUsername);
  } finally {
    await db.end().catch(() => {});
  }
});


test.afterAll(async () => {
  try {
    await authorizedFixtures?.cleanup();
  } finally {
    if (process.env.DATABASE_URL) {
      const db = new Client({ connectionString: process.env.DATABASE_URL });
      try {
        await db.connect();
        await cleanupTestUsers(db, testUsernames);
      } finally {
        await db.end().catch(() => {});
      }
    }
  }
});

test.afterEach(async () => {
  if (!process.env.DATABASE_URL) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await cleanupInventory(db);
  } finally {
    await db.end().catch(() => {});
  }
});

test("operator staging check and uncheck converge across devices and reload", async ({
  page,
  browser,
}, testInfo) => {
  const runId = uniqueTestId("warehouse_staging_run");
  const brand = `Warehouse E2E ${uniqueTestId("brand")}`;
  const material = `Warehouse E2E Topping ${uniqueTestId("material")}`;
  const date = await page.evaluate(() => {
    const now = new Date();
    return [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, "0"),
      String(now.getDate()).padStart(2, "0"),
    ].join("-");
  });
  const seededAt = Date.now();
  const stagedKey = `${runId}::${material}__lbs`;
  const payload = {
    dayState: {
      date,
      runs: [{
        id: runId,
        brand,
        flavor: "Staging",
        startedAt: seededAt,
        // This journey owns staging, not live production-clock catch-up.
        // Keep its canonical base stable while all staging writes remain real.
        pausedAt: seededAt,
        metaUpdatedAt: seededAt,
      }],
      currentIndex: 0,
      currentRunId: runId,
      resetAt: 0,
      substitutions: [],
      substitutionLog: [],
      stagedItems: {},
    },
    runValues: {
      [runId]: {
        casesNeeded: 1,
        pizzasPerCase: 10,
        app1Type: material,
        app1OzPerPizza: 1,
      },
    },
    runValuesUpdatedAt: { [runId]: seededAt },
  };
  await authorizedFixtures.seedCanonicalTodaySnapshot({
    token: managerToken,
    senderId: uniqueTestId("warehouse-staging-seed"),
    date,
    payload,
  });

  const browserErrors: string[] = [];
  const syncDiagnostics: Array<Record<string, string | number | boolean | null>> = [];
  const pendingOperatorApiRequests = trackPendingApiRequests(page);
  const stageValueByRequest = new WeakMap<
    object,
    {
      present: boolean;
      value: boolean | null;
      versionPresent: boolean;
      completeness: string | null;
      baseSnapshotPresent: boolean;
      responseEventsBeforeRequest: number;
      syncMetaPresent: boolean;
    }
  >();
  let completedSyncResponseEvents = 0;
  captureNavigationPageErrors(page, testInfo.project.name === "webkit", browserErrors);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname !== "/api/sync/today" || request.method() !== "PUT") return;
    let stageValue: boolean | null = null;
    let stagePresent = false;
    let stageVersionPresent = false;
    let completeness: string | null = null;
    let baseSnapshotPresent = false;
    let syncMetaPresent = false;
    try {
      const body = request.postDataJSON() as {
        syncMeta?: unknown;
        payload?: {
          completeness?: unknown;
          baseSnapshotId?: unknown;
          dayState?: {
            stagedItems?: Record<string, unknown>;
            stagedItemVersions?: Record<string, unknown>;
          };
        };
      };
      const stagedItems = body.payload?.dayState?.stagedItems;
      if (stagedItems && Object.prototype.hasOwnProperty.call(stagedItems, stagedKey)) {
        stagePresent = true;
        stageValue = Boolean(stagedItems[stagedKey]);
      }
      const stagedItemVersions = body.payload?.dayState?.stagedItemVersions;
      stageVersionPresent = !!stagedItemVersions
        && Object.prototype.hasOwnProperty.call(stagedItemVersions, stagedKey);
      completeness = typeof body.payload?.completeness === "string"
        ? body.payload.completeness
        : null;
      syncMetaPresent = !!body.syncMeta;
      baseSnapshotPresent = typeof body.payload?.baseSnapshotId === "string";
    } catch {
      // Record only safe request metadata when the body is not JSON.
    }
    stageValueByRequest.set(request, {
      present: stagePresent,
      value: stageValue,
      versionPresent: stageVersionPresent,
      completeness,
      baseSnapshotPresent,
      responseEventsBeforeRequest: completedSyncResponseEvents,
      syncMetaPresent,
    });
  });
  page.on("response", async (response) => {
    const url = new URL(response.url());
    if (url.pathname !== "/api/sync/today" || response.request().method() !== "PUT") return;
    completedSyncResponseEvents += 1;
    let reasonCode: string | null = null;
    let partialFallback: boolean | null = null;
    let stale: boolean | null = null;
    let serverStageValue: boolean | null = null;
    let serverStagePresent = false;
    try {
      const body = await response.json() as {
        reasonCode?: unknown;
        code?: unknown;
        partialFallback?: unknown;
        stale?: unknown;
        data?: { dayState?: { stagedItems?: Record<string, unknown> } };
      };
      const code = body.reasonCode ?? body.code;
      if (typeof code === "string") reasonCode = code;
      if (typeof body.partialFallback === "boolean") partialFallback = body.partialFallback;
      if (typeof body.stale === "boolean") stale = body.stale;
      const stagedItems = body.data?.dayState?.stagedItems;
      if (stagedItems && Object.prototype.hasOwnProperty.call(stagedItems, stagedKey)) {
        serverStagePresent = true;
        serverStageValue = Boolean(stagedItems[stagedKey]);
      }
    } catch {
      // Omit response payloads; status and protocol headers are sufficient.
    }
    if (syncDiagnostics.length < 20) {
      const requestStage = stageValueByRequest.get(response.request());
      syncDiagnostics.push({
        event: "sync-write",
        requestStagePresent: requestStage?.present ?? false,
        requestStageValue: requestStage?.value ?? null,
        requestStageVersionPresent: requestStage?.versionPresent ?? false,
        requestCompleteness: requestStage?.completeness ?? null,
        requestBaseSnapshotPresent: requestStage?.baseSnapshotPresent ?? false,
        requestResponseEventsBeforeSend: requestStage?.responseEventsBeforeRequest ?? 0,
        requestSyncMetaPresent: requestStage?.syncMetaPresent ?? false,
        status: response.status(),
        syncResponse: await response.headerValue("x-sync-response"),
        convergence: await response.headerValue("x-sync-convergence"),
        reasonCode,
        partialFallback,
        stale,
        stagingConflicts: await response.headerValue("x-sync-staging-conflicts"),
        serverStagePresent,
        serverStageValue,
      });
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await keepInventoryEventStreamsQuiet(page);
  await openAuthenticated(page, staffToken);
  await expect(page.getByTestId("tab-warehouse")).toBeVisible();
  await page.getByTestId("tab-warehouse").click();

  const details = page.getByTestId("warehouse-run-details");
  await expect(details).toBeVisible();
  await details.locator("summary").click();
  const stageButton = page.getByTestId(`stage-${runId}-${material}__lbs`);
  await expect(stageButton).toBeVisible();
  await expect(stageButton).toHaveAttribute("aria-pressed", "false");
  await stageButton.click();
  await expect(stageButton).toHaveAttribute("aria-pressed", "true");
  await attachVisualEvidence(page, testInfo, "operator-warehouse-staging-before-reload");

  const readSavedStage = async (): Promise<string | null> => {
    const db = new Client({ connectionString: process.env.DATABASE_URL });
    try {
      await db.connect();
      const result = await db.query<{ staged: string | null }>(
        `SELECT data->'dayState'->'stagedItems'->>$1 AS staged
         FROM daily_sync WHERE date = $2 AND scope = 'live'`,
        [stagedKey, date],
      );
      return result.rows[0]?.staged ?? null;
    } finally {
      await db.end().catch(() => {});
    }
  };
  try {
    await expect.poll(readSavedStage, { timeout: 20_000 }).toBe("true");
    await expect.poll(
      () => syncDiagnostics.some((entry) =>
        entry.requestStagePresent === true
        && entry.requestStageValue === true
        && entry.requestStageVersionPresent === true
      ),
      { timeout: 20_000 },
    ).toBe(true);
    expect(syncDiagnostics.some((entry) =>
      entry.requestStagePresent === true
      && entry.syncResponse === "partial-fallback"
    )).toBe(false);
  } catch (error) {
    const syncStatus = await page.getByTestId("sync-status-button")
      .getAttribute("title").catch(() => null);
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n`
      + `Sanitized sync evidence: ${JSON.stringify({ syncStatus, syncDiagnostics })}`,
    );
  }
  await waitForSyncWritesToSettle(page);

  const peerContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const peerPage = await peerContext.newPage();
    await keepInventoryEventStreamsQuiet(peerPage);
    const pendingPeerApiRequests = trackPendingApiRequests(peerPage);
    await openAuthenticated(peerPage, staffToken);
    await peerPage.getByTestId("tab-warehouse").click();
    const peerDetails = peerPage.getByTestId("warehouse-run-details");
    await expect(peerDetails).toBeVisible();
    await peerDetails.locator("summary").click();
    const peerStageButton = peerPage.getByTestId(`stage-${runId}-${material}__lbs`);
    await expect(peerStageButton).toHaveAttribute("aria-pressed", "true");
    await waitForSyncWritesToSettle(peerPage);

    const peerSyncDiagnostics: Array<Record<string, string | number | boolean | null>> = [];
    const peerResponseEvidence: Promise<void>[] = [];
    peerPage.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname !== "/api/sync/today" || request.method() !== "PUT") return;
      try {
        const body = request.postDataJSON() as {
          syncMeta?: unknown;
          payload?: {
            baseSnapshotId?: unknown;
            completeness?: unknown;
            dayState?: {
              stagedItems?: Record<string, unknown>;
              stagedItemVersions?: Record<string, unknown>;
            };
          };
        };
        const stagedItems = body.payload?.dayState?.stagedItems;
        const versions = body.payload?.dayState?.stagedItemVersions;
        peerSyncDiagnostics.push({
          event: "request",
          stagePresent: !!stagedItems && Object.hasOwn(stagedItems, stagedKey),
          stageValue: stagedItems && Object.hasOwn(stagedItems, stagedKey)
            ? Boolean(stagedItems[stagedKey])
            : null,
          versionPresent: !!versions && Object.hasOwn(versions, stagedKey),
          completeness: typeof body.payload?.completeness === "string"
            ? body.payload.completeness
            : null,
          baseSnapshotPresent: typeof body.payload?.baseSnapshotId === "string",
          syncMetaPresent: !!body.syncMeta,
        });
      } catch {
        peerSyncDiagnostics.push({ event: "request", parseFailed: true });
      }
    });
    peerPage.on("response", (response) => {
      const url = new URL(response.url());
      if (url.pathname !== "/api/sync/today" || response.request().method() !== "PUT") return;
      peerResponseEvidence.push((async () => {
        let reasonCode: string | null = null;
        let partialFallback: boolean | null = null;
        let stale: boolean | null = null;
        let responseStageValue: boolean | null = null;
        let responseStagePresent = false;
        try {
          const body = await response.json() as {
            reasonCode?: unknown;
            code?: unknown;
            partialFallback?: unknown;
            stale?: unknown;
            data?: { dayState?: { stagedItems?: Record<string, unknown> } };
          };
          const code = body.reasonCode ?? body.code;
          if (typeof code === "string") reasonCode = code;
          if (typeof body.partialFallback === "boolean") partialFallback = body.partialFallback;
          if (typeof body.stale === "boolean") stale = body.stale;
          const stagedItems = body.data?.dayState?.stagedItems;
          if (stagedItems && Object.hasOwn(stagedItems, stagedKey)) {
            responseStagePresent = true;
            responseStageValue = Boolean(stagedItems[stagedKey]);
          }
        } catch {
          // Keep only protocol metadata when the response is not JSON.
        }
        peerSyncDiagnostics.push({
          event: "response",
          status: response.status(),
          syncResponse: await response.headerValue("x-sync-response"),
          convergence: await response.headerValue("x-sync-convergence"),
          reasonCode,
          partialFallback,
          stale,
          responseStagePresent,
          responseStageValue,
        });
      })());
    });
    peerPage.on("requestfailed", (request) => {
      const url = new URL(request.url());
      if (url.pathname !== "/api/sync/today" || request.method() !== "PUT") return;
      peerSyncDiagnostics.push({
        event: "request-failed",
        failure: request.failure()?.errorText ?? "unknown network error",
      });
    });
    try {
      await peerStageButton.click();
      await expect(peerStageButton).toHaveAttribute("aria-pressed", "false");
      await expect.poll(readSavedStage, { timeout: 20_000 }).toBe("false");
    } catch (error) {
      await Promise.race([
        Promise.all(peerResponseEvidence),
        new Promise<void>((resolve) => setTimeout(resolve, 2_000)),
      ]);
      const evidence = {
        savedStage: await readSavedStage().catch((queryError: unknown) =>
          `unavailable:${queryError instanceof Error ? queryError.name : "query failed"}`,
        ),
        peerButtonPressed: await peerStageButton.getAttribute("aria-pressed").catch(() => null),
        peerSyncStatus: await peerPage.getByTestId("sync-status-button")
          .getAttribute("aria-label").catch(() => null),
        peerSyncDiagnostics,
        pendingApiRequests: {
          operator: pendingOperatorApiRequests(),
          peer: pendingPeerApiRequests(),
        },
        databaseWaitEvidence: await readSyncDatabaseWaitEvidence(),
      };
      console.error("Warehouse peer staging sync evidence:", JSON.stringify(evidence));
      await testInfo.attach("warehouse-peer-staging-sync-diagnostics.json", {
        body: JSON.stringify(evidence, null, 2),
        contentType: "application/json",
      });
      throw error;
    }
    await expect(stageButton).toHaveAttribute("aria-pressed", "false");

    await stageButton.click();
    await expect(stageButton).toHaveAttribute("aria-pressed", "true");
    await expect.poll(readSavedStage, { timeout: 20_000 }).toBe("true");
    await expect(peerStageButton).toHaveAttribute("aria-pressed", "true");
  } finally {
    await peerContext.close();
  }

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await page.getByTestId("tab-warehouse").click();
  await expect(details).toBeVisible();
  await details.locator("summary").click();
  const reloadedStageButton = page.getByTestId(`stage-${runId}-${material}__lbs`);
  await expect(reloadedStageButton).toHaveAttribute("aria-pressed", "true");
  await attachVisualEvidence(page, testInfo, "operator-warehouse-staging-after-reload");

  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
    await page.getByTestId("tab-warehouse").click();
    await expect(details).toBeVisible();
    await details.locator("summary").click();
    const responsiveStageButton = page.getByTestId(`stage-${runId}-${material}__lbs`);
    await expect(responsiveStageButton).toHaveAttribute("aria-pressed", "true");
    await responsiveStageButton.scrollIntoViewIfNeeded();
    await expect(responsiveStageButton).toBeInViewport();
    await attachVisualEvidence(
      page,
      testInfo,
      `operator-warehouse-staging-${viewport.width}x${viewport.height}`,
    );
  }

  try {
    await reloadedStageButton.click();
    await expect(reloadedStageButton).toHaveAttribute("aria-pressed", "false");
    await expect.poll(readSavedStage, { timeout: 20_000 }).toBe("false");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
    await page.getByTestId("tab-warehouse").click();
    await expect(details).toBeVisible();
    await details.locator("summary").click();
    await expect(page.getByTestId(`stage-${runId}-${material}__lbs`))
      .toHaveAttribute("aria-pressed", "false");
  } catch (error) {
    const syncStatus = await page.getByTestId("sync-status-button")
      .getAttribute("title").catch(() => null);
    const pressed = await reloadedStageButton
      .getAttribute("aria-pressed").catch(() => null);
    const persistedStage = await readSavedStage().catch(() => "unavailable");
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}\n`
      + `Sanitized uncheck evidence: ${JSON.stringify({
        syncStatus,
        pressed,
        persistedStage,
        syncDiagnostics,
      })}`,
    );
  }
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await page.getByTestId("tab-warehouse").click();
  await expect(details).toBeVisible();
  await details.locator("summary").click();
  await expect(page.getByTestId(`stage-${runId}-${material}__lbs`))
    .toHaveAttribute("aria-pressed", "false");
  expect(browserErrors).toEqual([]);
});

test("shows capped offsite transfer guidance and hides it when onsite stock covers demand", async ({
  page,
}, testInfo) => {
  const runId = uniqueTestId("warehouse_run");
  const browserErrors: string[] = [];
  trackPageErrorsWithReloadProof(page, browserErrors, testInfo, [
    { path: "/api/master-data/bootstrap", readPath: "/api/master-data/bootstrap" },
    { path: "/api/spec-import-aliases", readPath: "/api/spec-import-aliases" },
    { path: "/api/photo-aliases", readPath: "/api/photo-aliases" },
    { path: "/api/merged-away", readPath: "/api/merged-away" },
    { path: "/api/factory-data", readPath: "/api/factory-data" },
    { path: "/api/die-types", readPath: "/api/die-types" },
    { path: "/api/supervisor-pin", readPath: "/api/supervisor-pin" },
    {
      path: "/api/applicator-batch-evidence",
      readPath: "/api/applicator-batch-evidence?limit=500",
    },
    { path: "/api/brand-profiles", readPath: "/api/brand-profiles" },
    { path: "/api/incidents", readPath: "/api/incidents" },
    { path: "/api/field-checks/observations", readPath: "/api/field-checks" },
  ]);
  page.on("response", (response) => {
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await seedInventory(db);
    await seedRun(page, runId);
    await openAuthenticated(page, managerToken);
    await openInventory(page);

    const coverage = page.getByTestId("warehouse-coverage");
    const row = coverage
      .getByText(fixture.ingredientName, { exact: true })
      .locator("xpath=../..");
    await expect(row).toContainText("Short");
    await expect(row).toContainText(`Can cover 9 lbs from 9 lbs from ${fixture.locationName}.`);
    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-offsite-guidance.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-offsite-viewport.png"),
    });

    // Add enough stock through the authenticated restock API. This exercises
    // the same update/broadcast path the real Stock UI uses, so the mounted
    // Inventory tab recomputes without relying on an out-of-band DB mutation.
    const restock = await page.evaluate(
      async ({ itemKey, itemName, locationId }) => {
        const response = await fetch("/api/inventory/restock", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            itemKey,
            category: "ingredient",
            name: itemName,
            unit: "lbs",
            qty: 2.1,
            locationId,
          }),
        });
        return response.status;
      },
      {
        itemKey: fixture.itemKey,
        itemName: fixture.itemName,
        locationId: fixture.onsiteId,
      },
    );
    expect(restock).toBe(200);
    await expect(row).toContainText("Covered");
    await expect(row).not.toContainText("Can cover");
    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-onsite-covered.png"),
      fullPage: true,
    });

    // An ingredient swap on this device must win too: the server's run lines
    // never include today's swaps.
    await page.getByRole("button", { name: "Remove", exact: true }).click();
    await page.getByPlaceholder("Ingredient to replace").fill(fixture.ingredientName);
    await page.getByRole("button", { name: "Apply substitution" }).click();
    await expect(row).toBeHidden();
    await page.getByRole("button", { name: "Remove substitution" }).click();
    await expect(row).toContainText("Covered");

    // A local edit must win over the server's cached consumption lines.
    const releaseWrites = await holdSyncWrites(page);
    await page.getByTestId("tab-run").click();
    await page.getByTestId("input-casesNeeded").fill("10");
    await page.getByTestId("input-casesNeeded").blur();
    await openInventory(page);
    await expect(row).toContainText("Short");
    await releaseWrites();
    await verifyReloadDiagnostics(browserErrors, testInfo);
    expect(browserErrors).toEqual([]);
  } finally {
    await db.end().catch(() => {});
  }
});

test("explains restricted inventory actions to non-managers", async ({
  page,
}, testInfo) => {
  const browserErrors: string[] = [];
  captureNavigationPageErrors(page, testInfo.project.name === "webkit", browserErrors);
  page.on("response", (response) => {
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await seedInventory(db);
    await openAuthenticated(page, staffToken);
    await openInventory(page, false);

    const itemName = page.getByText(fixture.itemName, { exact: true });
    await expect(itemName).toBeVisible();
    await itemName.click();

    const addStock = page.getByRole("button", { name: "Add stock", exact: true });
    await expect(addStock).toBeVisible();
    await page.getByLabel(`Restock quantity for ${fixture.itemName}`, { exact: true }).fill("1");
    await expect(addStock).toBeEnabled();

    await expect(
      page.getByText(
        "Stock adjustment permission is required to change quantities. You can still record received stock.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByText(
        "Inventory Manager required to change stock records through transfers. You can still review current inventory.",
        { exact: true },
      ),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Apply adjustment", exact: true }),
    ).toBeDisabled();
    await expect(
      page.getByRole("button", { name: "Move stock", exact: true }),
    ).toBeDisabled();

    const capabilityStatuses = await page.evaluate(
      async ({ itemId, fromLocationId, toLocationId }) => {
        const [adjust, transfer] = await Promise.all([
          fetch("/api/inventory/adjust", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ itemId, qtyDelta: 1, note: "staff denial check" }),
          }),
          fetch("/api/inventory/transfer", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              itemId,
              fromLocationId,
              toLocationId,
              qty: 0.1,
            }),
          }),
        ]);
        return { adjust: adjust.status, transfer: transfer.status };
      },
      {
        itemId: fixture.itemId,
        fromLocationId: fixture.locationId,
        toLocationId: fixture.onsiteId,
      },
    );
    expect(capabilityStatuses).toEqual({ adjust: 403, transfer: 403 });

    await page.screenshot({
      path: testInfo.outputPath("warehouse-staff-inventory-restrictions.png"),
      fullPage: true,
    });
    expect(browserErrors).toEqual([]);
  } finally {
    await db.end().catch(() => {});
  }
});

test("keeps capped offsite transfer guidance readable on a phone", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });

  const runId = uniqueTestId("warehouse_phone_run");
  const browserErrors: string[] = [];
  const batchEvidenceLifecycle: string[] = [];
  trackPageErrorsWithReloadProof(page, browserErrors, testInfo, [
    { path: "/api/master-data/bootstrap", readPath: "/api/master-data/bootstrap" },
    { path: "/api/incidents", readPath: "/api/incidents" },
    { path: "/api/field-checks/observations", readPath: "/api/field-checks" },
    { path: "/api/factory-data", readPath: "/api/factory-data" },
    { path: "/api/die-types", readPath: "/api/die-types" },
    { path: "/api/supervisor-pin", readPath: "/api/supervisor-pin" },
    {
      path: "/api/applicator-batch-evidence",
      readPath: "/api/applicator-batch-evidence?limit=500",
    },
    { path: "/api/brand-profiles", readPath: "/api/brand-profiles" },
  ]);
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/applicator-batch-evidence") {
      batchEvidenceLifecycle.push(
        `${request.method()} started at ${Date.now()} (${request.resourceType()})`,
      );
    }
  });
  page.on("response", (response) => {
    const url = new URL(response.url());
    if (url.pathname === "/api/applicator-batch-evidence") {
      batchEvidenceLifecycle.push(
        `${response.request().method()} response ${response.status()} at ${Date.now()}`,
      );
    }
  });
  page.on("requestfailed", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/applicator-batch-evidence") {
      batchEvidenceLifecycle.push(
        `${request.method()} failed (${request.failure()?.errorText ?? "unknown"}) at ${Date.now()}`,
      );
    }
  });
  page.on("response", (response) => {
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await seedInventory(db);
    await seedRun(page, runId);
    await openAuthenticated(page, managerToken);
    await openInventory(page);

    const coverage = page.getByTestId("warehouse-coverage");
    const row = coverage
      .getByText(fixture.ingredientName, { exact: true })
      .locator("xpath=../..");
    const guidance = row.getByText(
      `Can cover 9 lbs from 9 lbs from ${fixture.locationName}.`,
      { exact: true },
    );

    await expect(row).toContainText("Short");
    await expect(guidance).toBeVisible();
    await expect(guidance).toHaveText(
      `Can cover 9 lbs from 9 lbs from ${fixture.locationName}.`,
    );

    const layout = await guidance.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      right: element.getBoundingClientRect().right,
    }));
    expect(layout.scrollWidth).toBe(layout.clientWidth);
    expect(layout.scrollHeight).toBe(layout.clientHeight);
    expect(layout.right).toBeLessThanOrEqual(390);

    const warehouseLabel = page.getByTestId("tab-warehouse").locator("span");
    const warehouseLabelBounds = await warehouseLabel.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return { height: rect.height, left: rect.left, right: rect.right };
    });
    expect(warehouseLabelBounds.height).toBeLessThanOrEqual(16);
    expect(warehouseLabelBounds.left).toBeGreaterThanOrEqual(0);
    expect(warehouseLabelBounds.right).toBeLessThanOrEqual(390);

    const applySubstitution = page.getByRole("button", {
      name: "Apply substitution",
      exact: true,
    });
    await applySubstitution.scrollIntoViewIfNeeded();
    const applyButtonClearsNav = await applySubstitution.evaluate((button) => {
      const nav = document.querySelector(".station-nav");
      if (!nav) return false;
      const buttonRect = button.getBoundingClientRect();
      const navRect = nav.getBoundingClientRect();
      return buttonRect.top >= 0
        && buttonRect.bottom <= navRect.top
        && navRect.bottom <= window.innerHeight;
    });
    expect(applyButtonClearsNav).toBe(true);
    await verifyReloadDiagnostics(browserErrors, testInfo);
    expect(browserErrors).toEqual([]);

    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-phone-guidance.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-phone-viewport.png"),
    });
    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-phone-substitution-form-viewport.png"),
    });
  } finally {
    try {
      await testInfo.attach("warehouse-phone-applicator-read-lifecycle.json", {
        contentType: "application/json",
        body: JSON.stringify({
          engine: testInfo.project.name,
          events: batchEvidenceLifecycle.slice(-24),
          browserErrors: browserErrors.slice(-8),
        }, null, 2),
      });
    } finally {
      await db.end().catch(() => {});
    }
  }
});

test("keeps capped offsite transfer guidance readable on a tablet", async ({
  page,
}, testInfo) => {
  const viewport = { width: 768, height: 1024 };
  await page.setViewportSize(viewport);

  const runId = uniqueTestId("warehouse_tablet_run");
  const browserErrors: string[] = [];
  trackPageErrorsWithReloadProof(page, browserErrors, testInfo, [
    { path: "/api/master-data/bootstrap", readPath: "/api/master-data/bootstrap" },
    { path: "/api/spec-import-aliases", readPath: "/api/spec-import-aliases" },
    { path: "/api/photo-aliases", readPath: "/api/photo-aliases" },
    { path: "/api/merged-away", readPath: "/api/merged-away" },
    { path: "/api/die-types", readPath: "/api/die-types" },
    { path: "/api/supervisor-pin", readPath: "/api/supervisor-pin" },
    { path: "/api/factory-data", readPath: "/api/factory-data" },
    { path: "/api/run-templates", readPath: "/api/run-templates" },
    { path: "/api/incidents", readPath: "/api/incidents" },
    { path: "/api/field-checks/observations", readPath: "/api/field-checks" },
    { path: "/api/sauce-recipes", readPath: "/api/sauce-recipes" },
    {
      path: "/api/applicator-batch-evidence",
      readPath: "/api/applicator-batch-evidence?limit=500",
    },
    { path: "/api/brand-profiles", readPath: "/api/brand-profiles" },
  ]);
  page.on("response", (response) => {
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await seedInventory(db);
    await seedRun(page, runId);
    await openAuthenticated(page, managerToken);
    await openInventory(page);

    const coverage = page.getByTestId("warehouse-coverage");
    const row = coverage
      .getByText(fixture.ingredientName, { exact: true })
      .locator("xpath=../..");
    const guidanceText = `Can cover 9 lbs from 9 lbs from ${fixture.locationName}.`;
    const guidance = row.getByText(guidanceText, { exact: true });

    await expect(row).toContainText("Short");
    await expect(guidance).toBeVisible();
    await expect(guidance).toHaveText(guidanceText);

    const layout = await guidance.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      right: element.getBoundingClientRect().right,
    }));
    expect(layout.scrollWidth).toBe(layout.clientWidth);
    expect(layout.scrollHeight).toBe(layout.clientHeight);
    expect(layout.right).toBeLessThanOrEqual(viewport.width);
    await verifyReloadDiagnostics(browserErrors, testInfo);
    expect(browserErrors).toEqual([]);

    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-tablet-guidance.png"),
      fullPage: true,
    });
    await page.screenshot({
      path: testInfo.outputPath("warehouse-coverage-tablet-viewport.png"),
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await expect(page.getByTestId("warehouse-coverage")).toBeVisible();

    const reloadedCoverage = page.getByTestId("warehouse-coverage");
    const reloadedRow = reloadedCoverage
      .getByText(fixture.ingredientName, { exact: true })
      .locator("xpath=../..");
    const reloadedGuidance = reloadedRow.getByText(guidanceText, { exact: true });

    await expect(reloadedRow).toContainText("Short");
    await expect(reloadedGuidance).toBeVisible();
    await expect(reloadedGuidance).toHaveText(guidanceText);

    const reloadedLayout = await reloadedGuidance.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      right: element.getBoundingClientRect().right,
    }));
    expect(reloadedLayout.scrollWidth).toBe(reloadedLayout.clientWidth);
    expect(reloadedLayout.scrollHeight).toBe(reloadedLayout.clientHeight);
    expect(reloadedLayout.right).toBeLessThanOrEqual(viewport.width);
    expect(browserErrors).toEqual([]);
  } finally {
    await db.end().catch(() => {});
  }
});

test("shows the Warehouse switchover handoff through real tab navigation", async ({
  page,
  request,
}, testInfo) => {
  const runId = uniqueTestId("warehouse_switchover_run");
  const nextRunId = uniqueTestId("warehouse_switchover_next");
  const browserErrors: string[] = [];
  let switchoverFixture: SwitchoverFixture | undefined;
  captureNavigationPageErrors(page, testInfo.project.name === "webkit", browserErrors);
  page.on("response", (response) => {
    if (response.status() >= 500) {
      browserErrors.push(`${response.status()} ${response.request().method()} ${response.url()}`);
    }
  });

  try {
    switchoverFixture = await seedRunningSwitchoverRun(
      request,
      managerToken,
      runId,
      nextRunId,
    );
    await page.addInitScript((marker) => {
      if (location.origin === "null" || sessionStorage.getItem(marker) === "1") return;
      sessionStorage.setItem(marker, "1");
      for (const key of Array.from({ length: localStorage.length }, (_, index) =>
        localStorage.key(index),
      )) {
        if (key?.startsWith("run-calc")) localStorage.removeItem(key);
      }
    }, `warehouse-switchover-cleanup-${runId}`);
    await openAuthenticated(page, managerToken);
    await expect(page.getByTestId("operational-state-badge")).toHaveText(
      "Confirmed server baseline",
      { timeout: 15_000 },
    );
    await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();

    const banner = page.getByTestId("banner-warehouse-switchover");
    await expect(banner).toBeHidden();

    await page.getByTestId("tab-warehouse").click();
    await expect(page.getByTestId("warehouse-page-heading")).toBeVisible();
    await expect(banner).toBeVisible();
    await expect(banner).toContainText(
      "Stage next run",
    );
    await expect(banner).toContainText(
      "Warehouse: 0.6 skids to switchover — stage packaging for the next run",
    );
    await expect(banner).toContainText(
      "frontline should already be staged; packaging goes now",
    );
    await expect(banner).toContainText("12 cases left at the press");
    await expect(banner).toContainText(/press stops ~\d{1,2}:\d{2}/);
    await expect(banner).toContainText(/line clear ~\d{1,2}:\d{2}/);
    await expect(banner).toContainText("Next up: Next Brand – Next Flavor.");
    await page.screenshot({
      path: testInfo.outputPath("warehouse-switchover-handoff.png"),
      fullPage: true,
    });

    await page.getByTestId("tab-run").click();
    await expect(banner).toBeHidden();

    // A local edit must win over the server's cached live calculation, even
    // while later server ticks still describe the values before the edit.
    const traysNeeded = page.getByTestId("output-trays-needed");
    await page.getByTestId("tab-dough").click();
    await expect(traysNeeded).toHaveAttribute("data-calc-source", "server");
    const traysBeforeEdit = Number((await traysNeeded.innerText()).replace(/,/g, ""));
    const releaseWrites = await holdSyncWrites(page);
    await page.getByTestId("tab-run").click();
    await page.getByTestId("input-casesNeeded").fill("400");
    await page.getByTestId("input-casesNeeded").blur();
    await page.getByTestId("tab-dough").click();
    // 200 more cases at one tray each; local math may also count dough on hand.
    const expectUpdatedTrays = async () => {
      await expect(traysNeeded).toHaveAttribute("data-calc-source", "local");
      await expect.poll(async () => Number((await traysNeeded.innerText()).replace(/,/g, "")))
        .toBeGreaterThan(traysBeforeEdit + 150);
    };
    await expectUpdatedTrays();
    await page.waitForTimeout(12_000);
    await expectUpdatedTrays();
    await releaseWrites();
    await page.getByTestId("tab-run").click();

    const stopButton = page.getByRole("button", { name: "STOP RUN", exact: true });
    await expect(stopButton).toBeVisible();
    await stopButton.click();
    await expect(stopButton).toBeHidden({ timeout: 15_000 });
    await expect.poll(
      () =>
        page.evaluate((id) => {
          const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as {
            runs?: Array<{ id?: string; endedAt?: number }>;
          };
          return day.runs?.find((run) => run.id === id)?.endedAt ?? null;
        }, runId),
      { timeout: 15_000 },
    ).toBeTruthy();

    await page.getByTestId("tab-warehouse").click();
    await expect(banner).toBeHidden();
    expect(browserErrors).toEqual([]);
  } finally {
    if (switchoverFixture) {
      await removeSwitchoverFixture(switchoverFixture);
    }
  }
});
