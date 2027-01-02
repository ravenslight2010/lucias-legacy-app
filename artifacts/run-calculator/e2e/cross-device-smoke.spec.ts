/**
 * Cross-device release smoke:
 * sign in → select the newly-created run → start → pause → resume → reload →
 * survive one failed foreground sync pull → recover on the next online event.
 *
 * This is deliberately a small journey. Timer catch-up, detailed mobile layout,
 * and individual failed-write regressions belong to their focused suites.
 */

import { localDay } from "./localDay";
import { expect, test as baseTest, type Page } from "@playwright/test";
import { Client } from "pg";
import { selectCanonicalFixtureRun } from "./canonical-run-selection";
import { cleanupTestUsers, requireIsolatedTestDatabase } from "./isolation";
import {
  dismissOnboardingIfPresent,
  signUpAndHandleOnboarding,
} from "./onboarding";

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const testUsernames = new Set<string>();

// This journey injects a failed fetch through page.route(). A WebKit service
// worker can satisfy that request before Playwright observes it; Chromium
// retains its default service-worker behavior.
const test = baseTest.extend({
  serviceWorkers: async ({ browserName }, use) => {
    await use(browserName === "webkit" ? "block" : "allow");
  },
});

function uid(): string {
  return `e2e_matrix_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
}

test.beforeEach(async () => {
  const url = requireIsolatedTestDatabase("cross-device smoke beforeEach");
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await db.query("DELETE FROM daily_sync WHERE date = $1", [
      localDay(),
    ]);
  } finally {
    await db.end().catch(() => {});
  }
});

test.afterAll(async () => {
  if (!process.env.DATABASE_URL || testUsernames.size === 0) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await cleanupTestUsers(db, testUsernames);
  } finally {
    await db.end().catch(() => {});
  }
});

async function dismissOnboarding(page: Page): Promise<void> {
  await dismissOnboardingIfPresent(page);
}

async function seedPendingRun(page: Page): Promise<string> {
  const runId = `smoke-run-${Date.now()}-${crypto.randomUUID().replace(/-/g, "").slice(0, 5)}`;
  const seedStamp = Date.now();
  await page.evaluate((id) => {
    const dayKey = "run-calc-day";
    const runValuesKey = `run-calc-run-${id}`;
    const day = JSON.parse(localStorage.getItem(dayKey) ?? "{}") as {
      date?: string;
      runs?: Array<Record<string, unknown>>;
      currentIndex?: number;
    };
    const today = ((d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`)(new Date());
    localStorage.setItem(
      dayKey,
      JSON.stringify({
        ...day,
        date: today,
        runs: [{ id, brand: "Smoke", flavor: "Lifecycle" }],
        currentIndex: 0,
      }),
    );
    // Keep the lifecycle smoke fixture valid under the case-based production
    // readiness rule. The test exercises sync/lifecycle recovery, not missing
    // setup validation.
    localStorage.setItem(
      runValuesKey,
      JSON.stringify({ casesNeeded: 1, pizzasPerCase: 1 }),
    );
  }, runId);
  // Home reads the day state during mount, so reload after seeding rather than
  // trying to mutate React state from the fixture.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  const today = localDay();
  const epochResponse = await page.request.get("/api/sync/reset-epoch", {
    failOnStatusCode: true,
  });
  const { epoch = 0 } = (await epochResponse.json()) as { epoch?: number };
  const baselineResponse = await page.request.get(`/api/sync/today?today=${today}`, {
    failOnStatusCode: true,
  });
  const baseSnapshotId = baselineResponse.headers()["x-sync-snapshot"];
  expect(baseSnapshotId).toBeTruthy();
  const seedResponse = await page.request.put(
    `/api/sync/today?today=${today}&epoch=${epoch}`,
    {
      data: {
        senderId: `cross-device-smoke-${runId}`,
        payload: {
          dayState: {
            date: today,
            runs: [{
              id: runId,
              brand: "Smoke",
              flavor: "Lifecycle",
              metaUpdatedAt: seedStamp,
            }],
            currentIndex: 0,
            resetAt: 0,
          },
          runValues: { [runId]: { casesNeeded: 1, pizzasPerCase: 1 } },
          runValuesUpdatedAt: { [runId]: seedStamp },
          syncVersion: 1,
          completeness: "complete",
          baseSnapshotId,
        },
      },
      failOnStatusCode: true,
    },
  );
  expect(seedResponse.ok()).toBe(true);
  // An operational start is evaluated against the canonical daily snapshot.
  // Confirm that the direct fixture seed reached that snapshot before issuing
  // the lifecycle command; otherwise a valid start can be evaluated against
  // an empty server baseline.
  await expect
    .poll(async () => (await readCanonicalRun(page, runId))?.id, {
      timeout: 25_000,
    })
    .toBe(runId);
  return runId;
}

async function selectedRunId(page: Page): Promise<string> {
  return page.evaluate(() => {
    const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as {
      runs?: Array<{ id?: string }>;
      currentIndex?: number;
    };
    const run = day.runs?.[day.currentIndex ?? 0];
    if (!run?.id) throw new Error("The smoke account has no selected run");
    return run.id;
  });
}

async function readSelectedRun(page: Page): Promise<{
  id: string;
  startedAt?: number;
  pausedAt?: number;
  endedAt?: number;
  stoppages?: Array<{ type?: string; endedAt?: number }>;
}> {
  return page.evaluate(() => {
    const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}") as {
      runs?: Array<{
        id: string;
        startedAt?: number;
        pausedAt?: number;
        endedAt?: number;
        stoppages?: Array<{ type?: string; endedAt?: number }>;
      }>;
      currentIndex?: number;
    };
    const run = day.runs?.[day.currentIndex ?? 0];
    if (!run) throw new Error("The selected run disappeared from local state");
    return run;
  });
}

async function readCanonicalRun(
  page: Page,
  runId: string,
): Promise<{
  id: string;
  startedAt?: number;
  pausedAt?: number;
} | undefined> {
  const today = localDay();
  const response = await page.request.get(`/api/sync/today?today=${today}`, {
    failOnStatusCode: true,
  });
  const body = await response.json() as {
    dayState?: {
      runs?: Array<{ id: string; startedAt?: number; pausedAt?: number }>;
    };
  };
  return body.dayState?.runs?.find((run) => run.id === runId);
}
async function dismissPauseDecision(page: Page): Promise<void> {
  const noButton = page.getByTestId("pause-stop-tunnel-no");
  // The decision prompt is intentionally short-lived and may resolve to its
  // safe default while the page is re-rendering. The persisted pausedAt check
  // below is the authoritative assertion; a disappearing prompt is harmless.
  await noButton.click({ timeout: 1_000 }).catch(() => {});
}

test("staff lifecycle recovers across desktop and phone layouts", async ({
  page,
}) => {
  const username = uid();
  testUsernames.add(username);
  await signUpAndHandleOnboarding(page, username, PASSWORD, {
    signupCode: SIGNUP_CODE,
    // This journey exercises the onboarding POST after installing its
    // cross-device fixture, not during the initial sign-up.
    onboarding: false,
  });
  const runId = await seedPendingRun(page);
  // The reload used to install the pending run can race the first-login
  // mutation; make the post-reload boundary explicit before clicking tabs.
  await dismissOnboarding(page);

  // A device-local blank may remain selected after canonical bootstrap.
  await selectCanonicalFixtureRun(page, runId);
  expect(await selectedRunId(page)).toBe(runId);
  await expect(page.getByTestId("button-start-run")).toBeVisible();

  await page.getByTestId("button-start-run").click();
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await expect.poll(async () => (await readSelectedRun(page)).id).toBe(runId);
  await expect.poll(
    async () => (await readCanonicalRun(page, runId))?.startedAt,
    { timeout: 25_000 },
  ).toBeTruthy();

  await page.getByRole("button", { name: /pause run/i }).click();
  await expect.poll(
    async () => (await readCanonicalRun(page, runId))?.pausedAt,
    { timeout: 25_000 },
  ).toBeTruthy();
  await expect(page.getByTestId("resume-run")).toBeVisible();

  // Resume is a real lifecycle write, not just a visual toggle.
  await page.getByTestId("resume-run").click();
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await expect.poll(
    async () => (await readCanonicalRun(page, runId))?.pausedAt,
    { timeout: 25_000 },
  ).toBeUndefined();

  // The running state and the selected run survive a receiving-device reload.
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await expect.poll(async () => (await selectedRunId(page))).toBe(runId);

  let failedPull = false;
  await page.route("**/api/sync/today?*", async (route) => {
    if (route.request().method() === "GET" && !failedPull) {
      failedPull = true;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await page.bringToFront();
  // The initial page-load focus can consume the scheduler's 500 ms wake
  // coalescing window. Wait for that boundary before injecting the wake this
  // scenario is intended to verify.
  await page.waitForTimeout(550);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect.poll(() => failedPull, {
    timeout: 25_000,
    message: "the failed canonical pull should reach Playwright's route",
  }).toBe(true);
  await page.unroute("**/api/sync/today?*");
  const recoveredPull = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      response.url().includes("/api/sync/today"),
  );
  // The foreground scheduler coalesces wake signals for 500 ms. Let the
  // failed pull finish its recovery window before asking for a new attempt.
  await page.waitForTimeout(550);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await recoveredPull;
  expect(failedPull).toBe(true);

  await expect
    .poll(async () => (await readSelectedRun(page)).stoppages?.filter(
      (stop) => stop.type === "pause",
    ).length)
    .toBe(1);
  await expect(page.locator('[title^="Transport connected · "]')).toBeVisible();
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible({ timeout: 25_000 });
  await expect.poll(async () => (await selectedRunId(page))).toBe(runId);
});
