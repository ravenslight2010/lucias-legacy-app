/**
 * Standard two-device convergence matrix.
 *
 * This is intentionally separate from focused unit/API suites. Each test uses
 * one throwaway account in two independent browser contexts: desktop device A
 * and phone-sized device B. The harness labels requests and captures both
 * devices when a boundary diverges.
 */

import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import { selectCanonicalFixtureRun } from "./canonical-run-selection";
import {
  AuthorizedBrowserFixtures,
  cleanupTestUsers,
  requireIsolatedTestDatabase,
} from "./isolation";
import { requireLocalFixtureApiOrigin } from "./isolatedApiOrigin";
import {
  MultiDeviceSession,
  type DeviceDefinition,
  type SyncPayload,
  today,
  uniqueRunId,
} from "./multi-device-harness";
import { signUpAndHandleOnboarding } from "./onboarding";

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const users = new Set<string>();

async function signUp(page: Page, username: string): Promise<void> {
  await signUpAndHandleOnboarding(page, username, PASSWORD, {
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

async function clearToday(): Promise<void> {
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("multi-device convergence beforeEach"),
  });
  try {
    await db.connect();
    await db.query("DELETE FROM daily_sync WHERE date = $1", [today()]);
  } finally {
    await db.end().catch(() => {});
  }
}

async function promoteToManager(page: Page): Promise<void> {
  const identity = await page.evaluate(async () => {
    const response = await fetch("/api/me");
    return response.ok ? await response.json() as { userId?: string } : null;
  });
  if (!identity?.userId) throw new Error("[device-a] signed-in user identity was unavailable");
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("multi-device manager fixture"),
  });
  try {
    await db.connect();
    await db.query("UPDATE user_roles SET role = 'manager' WHERE user_id = $1", [identity.userId]);
  } finally {
    await db.end().catch(() => {});
  }
}

function seededPayload(runId: string, casesNeeded = 40): SyncPayload {
  return {
    dayState: {
      date: today(),
      currentIndex: 0,
      runs: [{ id: runId, brand: "Multi-device", flavor: "Convergence" }],
    },
    runValues: {
      [runId]: { casesNeeded, casesPerSkid: 12 },
    },
    runValuesUpdatedAt: { [runId]: 1 },
  };
}

test.beforeEach(clearToday);

test.afterAll(async () => {
  if (!process.env.DATABASE_URL || users.size === 0) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    await cleanupTestUsers(db, users);
  } finally {
    await db.end().catch(() => {});
  }
});

test.describe("multi-device convergence", () => {
  test("simultaneous edits converge to one canonical value on both devices", async ({
    browser,
  }, testInfo) => {
    const username = `e2e_multi_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
    users.add(username);
    const runId = uniqueRunId("simultaneous");
    const session = await MultiDeviceSession.create(
      browser,
      (page) => signUp(page, username),
      undefined,
      {
        beforeNavigate: async (page, device) => {
          if (device !== "device-a") return;
          const epochResponse = await page.request.get("/api/sync/reset-epoch");
          expect(epochResponse.ok(), "fixture reset epoch must be readable").toBe(true);
          const epochBody = await epochResponse.json() as { epoch?: number };
          const epoch = typeof epochBody.epoch === "number" ? epochBody.epoch : 0;
          const response = await page.request.put(
            `/api/sync/today?today=${today()}&epoch=${epoch}`,
            {
              data: {
                senderId: "multi-device-device-a",
                payload: seededPayload(runId),
              },
            },
          );
          expect(
            response.ok(),
            `canonical fixture PUT failed before device startup: ${response.status()}`,
          ).toBe(true);
        },
      },
    );
    try {
      await selectCanonicalFixtureRun(session.page("device-a"), runId);
      await selectCanonicalFixtureRun(session.page("device-b"), runId);
      await expect(session.page("device-a").getByTestId("input-casesNeeded")).toHaveValue("40");
      await expect(session.page("device-b").getByTestId("input-casesNeeded")).toHaveValue("40");

      await session.withDiagnostics(testInfo, async () => {
        const heldA = await session.holdFirstSyncWrite("device-a");
        const heldB = await session.holdFirstSyncWrite("device-b");
        await session.page("device-a").getByTestId("input-casesNeeded").fill("17");
        await session.page("device-b").getByTestId("input-casesNeeded").fill("17");
        await Promise.all([heldA.observed, heldB.observed]);
        session.mark("device-a", "manual edit 17 coordinated");
        session.mark("device-b", "manual edit 17 coordinated");
        await Promise.all([heldA.release(), heldB.release()]);

        let canonicalCasesNeeded: number | undefined;
        await expect.poll(async () => {
          const body = await session.getToday("device-a", today());
          const values = body.runValues as Record<string, { casesNeeded?: number }> | undefined;
          canonicalCasesNeeded = values?.[runId]?.casesNeeded;
          return canonicalCasesNeeded === 17;
        }, { timeout: 15_000, message: "server did not commit the coordinated edit" }).toBe(true);

        await expect.poll(
          () => session.localRunValue("device-a", runId, "casesNeeded"),
          { timeout: 15_000, message: "device-a did not adopt canonical casesNeeded" },
        ).toBe(17);
        await expect.poll(
          () => session.localRunValue("device-b", runId, "casesNeeded"),
          { timeout: 15_000, message: "device-b did not adopt canonical casesNeeded" },
        ).toBe(17);
        await Promise.all([
          session.page("device-a").reload({ waitUntil: "domcontentloaded" }),
          session.page("device-b").reload({ waitUntil: "domcontentloaded" }),
        ]);
        await Promise.all([
          session.page("device-a").getByTestId("tab-run").waitFor({ state: "attached" }),
          session.page("device-b").getByTestId("tab-run").waitFor({ state: "attached" }),
        ]);
        await Promise.all([
          session.page("device-a").getByTestId("tab-run").click(),
          session.page("device-b").getByTestId("tab-run").click(),
        ]);
        await expect(session.page("device-a").getByTestId("input-casesNeeded"))
          .toHaveValue("17");
        await expect(session.page("device-b").getByTestId("input-casesNeeded"))
          .toHaveValue("17");
      });
    } finally {
      await session.close();
    }
  });

  test("offline peer adopts the active edit after wake and reload", async ({
    browser,
  }, testInfo) => {
    const username = `e2e_multi_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
    users.add(username);
    const session = await MultiDeviceSession.create(
      browser,
      (page) => signUp(page, username),
      undefined,
      {
        // This case injects a failed foreground pull with page.route. WebKit's
        // service worker can satisfy the API request before Playwright sees it.
        serviceWorkers: testInfo.project.name.includes("webkit") ? "block" : "allow",
      },
    );
    const runId = uniqueRunId("wake");
    try {
      await session.putToday("device-a", today(), seededPayload(runId));
      await session.page("device-a").reload({ waitUntil: "domcontentloaded" });
      await session.page("device-b").reload({ waitUntil: "domcontentloaded" });
      await selectCanonicalFixtureRun(session.page("device-a"), runId);
      await selectCanonicalFixtureRun(session.page("device-b"), runId);
      await expect(session.page("device-b").getByTestId("input-casesNeeded")).toHaveValue("40");

      await session.withDiagnostics(testInfo, async () => {
        await session.page("device-b").goto("/sign-in", { waitUntil: "domcontentloaded" });
        await session.setOffline("device-b", true);
        await session.page("device-a").getByTestId("input-casesNeeded").fill("31");
        await expect.poll(async () => {
          const body = await session.getToday("device-a", today());
          const values = body.runValues as Record<string, { casesNeeded?: number }> | undefined;
          return values?.[runId]?.casesNeeded;
        }, { timeout: 15_000, message: "server did not commit device-a edit" }).toBe(31);
        await expect.poll(
          () => session.localRunValue("device-b", runId, "casesNeeded"),
          { timeout: 5_000, message: "offline device changed before wake" },
        ).toBe(40);

        // Make the first foreground recovery pull fail after reconnecting.
        // The retry must adopt A's newer canonical value before B can publish
        // its cached snapshot, and a later refresh must keep that convergence.
        let allowRecoveryPull = false;
        const blockRecoveryPulls = async (route: import("@playwright/test").Route) => {
          if (!allowRecoveryPull && route.request().method() === "GET") {
            session.mark("device-b", "failed foreground recovery pull");
            await route.abort("failed");
            return;
          }
          await route.continue();
        };
        await session.page("device-b").route("**/api/sync/today**", blockRecoveryPulls);
        await session.page("device-b").route("**/api/sync/events**", blockRecoveryPulls);
        await session.setOffline("device-b", false);
        session.mark("device-b", "wake/reconnect requested");
        await session.page("device-b").goto("/", { waitUntil: "domcontentloaded" });
        await session.page("device-b").bringToFront();
        await session.page("device-b").evaluate(() => {
          window.dispatchEvent(new Event("focus"));
        });
        await expect(session.page("device-b").getByTestId("foreground-recovery-status"))
          .toContainText("Couldn't confirm", { timeout: 15_000 });
        allowRecoveryPull = true;
        await session.page("device-b").unroute("**/api/sync/today**", blockRecoveryPulls);
        await session.page("device-b").unroute("**/api/sync/events**", blockRecoveryPulls);
        await session.page("device-b").getByTestId("button-retry-foreground-recovery").click();
        await expect.poll(
          () => session.localRunValue("device-b", runId, "casesNeeded"),
          { timeout: 15_000, message: "device-b did not adopt after reconnect" },
        ).toBe(31);
        await expect(session.page("device-a").getByTestId("input-casesNeeded")).toHaveValue("31");
        await expect(session.page("device-b").getByTestId("input-casesNeeded")).toHaveValue("31");

        await session.page("device-b").reload({ waitUntil: "domcontentloaded" });
        await session.page("device-b").getByTestId("tab-run").waitFor({ state: "attached" });
        await expect.poll(
          () => session.localRunValue("device-b", runId, "casesNeeded"),
          { timeout: 15_000, message: "device-b lost the adopted value after reload" },
        ).toBe(31);
        const canonical = await session.getToday("device-a", today());
        const values = canonical.runValues as Record<string, { casesNeeded?: number }>;
        expect(values[runId]?.casesNeeded, "server canonical casesNeeded").toBe(31);
      });
    } finally {
      await session.close();
    }
  });

  test("second operator view adopts canonical state after reconnect @focused-only", async ({
    browser,
    playwright,
  }, testInfo) => {
    const username = `e2e_multi_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
    const fixtures = await AuthorizedBrowserFixtures.create(
      playwright,
      requireLocalFixtureApiOrigin("second operator reconnect fixtures"),
      SIGNUP_CODE,
    );
    const runId = uniqueRunId("operator-reconnect");
    let session: MultiDeviceSession | undefined;
    let blockedSyncTraffic: { release: () => Promise<void> } | undefined;
    try {
      const account = await fixtures.createAccount({
        username,
        password: PASSWORD,
        capabilities: [],
        onboardingSeen: true,
      });
      let peerNavigations = 0;
      const devices: DeviceDefinition[] = [
        { name: "device-a", viewport: { width: 1280, height: 900 } },
        {
          name: "device-b",
          viewport: { width: 390, height: 844 },
          isMobile: true,
          initialPath: "/",
          readyTestId: "tab-run",
        },
      ];
      const activeSession = await MultiDeviceSession.create(browser, async (page) => {
        await page.goto("/sign-in", { waitUntil: "domcontentloaded" });
        await page.context().addCookies([{
          name: "rc_auth",
          value: account.token,
          url: new URL(page.url()).origin,
        }]);
        await page.goto("/", { waitUntil: "domcontentloaded" });
      }, devices, {
        beforeNavigate: (page, device) => {
          if (device !== "device-b") return;
          page.on("framenavigated", (frame) => {
            if (frame === page.mainFrame()) peerNavigations += 1;
          });
        },
      });
      session = activeSession;
      const peer = activeSession.page("device-b");
      const operator = activeSession.page("device-a");
      const peerInput = peer.getByTestId("input-casesNeeded");

      await activeSession.withDiagnostics(testInfo, async () => {
        await activeSession.putToday("device-a", today(), seededPayload(runId, 40));

        await operator.reload({ waitUntil: "domcontentloaded" });
        await operator.getByTestId("tab-run").waitFor({ state: "attached" });
        await operator.getByTestId("tab-run").click();
        const casesNeededInput = operator.getByTestId("input-casesNeeded");
        await expect(casesNeededInput).toHaveValue("40");

        await expect(peerInput).toHaveValue("40", { timeout: 20_000 });
        let peerNavigationCount = peerNavigations;

        // A normal operator edit must reach the peer over live sync, without
        // reloading the peer page.
        await casesNeededInput.fill("31");
        await casesNeededInput.press("Tab");
        await expect.poll(async () => {
          const body = await activeSession.getToday("device-a", today());
          const values = body.runValues as Record<string, { casesNeeded?: number }> | undefined;
          return values?.[runId]?.casesNeeded;
        }, { timeout: 15_000, message: "operator edit did not reach canonical sync state" })
          .toBe(31);
        await expect(peerInput).toHaveValue("31", { timeout: 15_000 });
        expect(peerNavigations).toBe(peerNavigationCount);

        // BrowserContext.setOffline() can leave an established EventSource
        // alive, so block sync and reload once to create a controlled offline
        // baseline. The subsequent wake must recover without another reload.
        blockedSyncTraffic = await activeSession.blockSyncTraffic("device-b");
        await peer.reload({ waitUntil: "domcontentloaded" });
        await expect(peerInput).toHaveValue("31");
        peerNavigationCount = peerNavigations;

        let observeRecovery = false;
        let recoveryReadResponses = 0;
        peer.on("response", (response) => {
          if (!observeRecovery || response.request().method() !== "GET") return;
          if (
            new URL(response.url()).pathname === "/api/sync/today" &&
            response.ok()
          ) {
            recoveryReadResponses += 1;
          }
        });

        await activeSession.setOffline("device-b", true);
        await expect.poll(() => peer.evaluate(() => navigator.onLine)).toBe(false);
        await casesNeededInput.fill("27");
        await casesNeededInput.press("Tab");
        await expect.poll(async () => {
          const body = await activeSession.getToday("device-a", today());
          const values = body.runValues as Record<string, { casesNeeded?: number }> | undefined;
          return values?.[runId]?.casesNeeded;
        }, { timeout: 15_000, message: "second operator edit did not reach canonical sync state" })
          .toBe(27);
        await expect(peerInput).toHaveValue("31");

        observeRecovery = true;
        await activeSession.setOffline("device-b", false);
        await expect.poll(() => peer.evaluate(() => navigator.onLine)).toBe(true);
        await peer.evaluate(() => window.dispatchEvent(new Event("focus")));
        await blockedSyncTraffic.release();
        blockedSyncTraffic = undefined;
        await peer.evaluate(() => window.dispatchEvent(new Event("focus")));
        await expect.poll(() => recoveryReadResponses, {
          timeout: 15_000,
          message: "peer did not complete a canonical recovery read after wake",
        }).toBeGreaterThan(0);
        await expect(peerInput).toHaveValue("27", { timeout: 20_000 });
        expect(peerNavigations).toBe(peerNavigationCount);
      });
    } finally {
      await blockedSyncTraffic?.release();
      await session?.close();
      await fixtures.cleanup({ syncDates: [today()] });
    }
  });

  test("offline peer cannot resurrect a deleted run after reconnect and reload", async ({
    browser,
  }, testInfo) => {
    const username = `e2e_multi_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
    users.add(username);
    const session = await MultiDeviceSession.create(browser, (page) => signUp(page, username));
    const runId = uniqueRunId("delete");
    let blockedSyncTraffic: Awaited<
      ReturnType<MultiDeviceSession["blockSyncTraffic"]>
    > | undefined;
    try {
      const seeded = seededPayload(runId);
      await session.putToday("device-a", today(), seeded);
      await session.page("device-a").reload({ waitUntil: "domcontentloaded" });
      await session.page("device-b").reload({ waitUntil: "domcontentloaded" });
      await expect.poll(() => session.localRunExists("device-b", runId)).toBe(true);
      await expect(
        session.page("device-b").getByTestId("operational-state-badge"),
      ).toHaveText("Confirmed server baseline", { timeout: 20_000 });

      await session.withDiagnostics(testInfo, async () => {
        // Keep the app mounted while the peer sleeps so the online/focus
        // recovery path is exercised on wake. A navigation to /sign-in
        // unmounted sync, then a return to / tested only initial boot.
        blockedSyncTraffic = await session.blockSyncTraffic("device-b");
        await session.setOffline("device-b", true);
        const deleted: SyncPayload = {
          ...seeded,
          dayState: { ...seeded.dayState, runs: [], currentIndex: 0 },
          deletedItems: { runs: [runId] },
          runValues: {},
          runValuesUpdatedAt: {},
        };
        const write = await session.putToday("device-a", today(), deleted);
        const canonical = write.data as SyncPayload;
        expect(canonical.dayState.runs, "server run list after deletion").toEqual([]);
        expect(canonical.deletedItems?.runs, "server deletion tombstone").toContain(runId);
        await expect.poll(
          () => session.localRunExists("device-a", runId),
          { timeout: 15_000, message: "device-a did not apply its deletion" },
        ).toBe(false);

        await session.setOffline("device-b", false);
        session.mark("device-b", "wake/reconnect requested after deletion");
        await blockedSyncTraffic.release();
        blockedSyncTraffic = undefined;
        await session.page("device-b").evaluate(() =>
          window.dispatchEvent(new Event("focus")),
        );
        await expect.poll(
          () => session.localRunExists("device-b", runId),
          { timeout: 15_000, message: "device-b resurrected a deleted run after wake" },
        ).toBe(false);
        await session.page("device-b").reload({ waitUntil: "domcontentloaded" });
        await session.page("device-b").getByTestId("tab-run").waitFor({ state: "attached" });
        await expect.poll(
          () => session.localRunExists("device-b", runId),
          { timeout: 15_000, message: "device-b resurrected a deleted run after reload" },
        ).toBe(false);

        const final = await session.getToday("device-a", today());
        const finalDay = final.dayState as SyncPayload["dayState"];
        const finalValues = final.runValues as Record<string, unknown> | undefined;
        expect(finalDay.runs.some((run) => run.id === runId), "server resurrected deleted run")
          .toBe(false);
        expect(finalValues?.[runId], "server resurrected deleted run values").toBeUndefined();
      });
    } finally {
      await blockedSyncTraffic?.release();
      await session.close();
    }
  });

  test("reset epoch prevents an offline peer from re-adopting cleared state", async ({
    browser,
  }, testInfo) => {
    const username = `e2e_multi_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;
    users.add(username);
    const session = await MultiDeviceSession.create(browser, (page) => signUp(page, username));
    const runId = uniqueRunId("reset");
    try {
      await promoteToManager(session.page("device-a"));
      const seeded = seededPayload(runId);
      await session.putToday("device-a", today(), seeded);
      await session.page("device-a").reload({ waitUntil: "domcontentloaded" });
      await session.page("device-b").reload({ waitUntil: "domcontentloaded" });
      await expect.poll(() => session.localRunExists("device-b", runId)).toBe(true);

      await session.withDiagnostics(testInfo, async () => {
        await session.page("device-b").goto("/sign-in", { waitUntil: "domcontentloaded" });
        await session.setOffline("device-b", true);
        const resetPage = session.page("device-a");
        // The tab already exists before the server broadcasts reset. Register
        // for the reset-triggered reload first; waiting for the existing tab
        // alone can race the page's navigation and make localStorage unreadable.
        const resetNavigation = resetPage.waitForEvent("framenavigated", {
          predicate: (frame) => frame === resetPage.mainFrame(),
          timeout: 20_000,
        });
        const response = await resetPage.request.post("/api/sync/reset", {
          data: { reason: "multi-device convergence fixture" },
        });
        expect(response.status(), "manager reset response").toBe(200);
        const resetBody = await response.json() as { epoch?: number };
        expect(resetBody.epoch, "reset epoch").toBeGreaterThan(0);
        await resetNavigation;
        await resetPage.waitForLoadState("domcontentloaded");
        await resetPage.getByTestId("tab-run")
          .waitFor({ state: "attached", timeout: 15_000 });
        await expect.poll(
          () => session.localRunExists("device-a", runId),
          { timeout: 15_000, message: "device-a did not apply its reset" },
        ).toBe(false);

        await session.setOffline("device-b", false);
        session.mark("device-b", "wake/reconnect requested after reset");
        await session.page("device-b").goto("/", { waitUntil: "domcontentloaded" });
        await expect.poll(
          () => session.localRunExists("device-b", runId),
          { timeout: 15_000, message: "device-b re-adopted pre-reset state after wake" },
        ).toBe(false);
        const recoveredPeer = session.page("device-b");
        // Epoch recovery can replace the document. Wait for it to finish
        // before requesting another navigation against the recovered page.
        await recoveredPeer.getByTestId("tab-run").waitFor({ state: "attached" });
        await expect(recoveredPeer.getByTestId("sync-status-button"))
          .toHaveAttribute("title", /^Transport connected · /, { timeout: 15_000 });
        const documentBeforeReload = await recoveredPeer.evaluate(() => performance.timeOrigin);
        try {
          await recoveredPeer.goto(recoveredPeer.url(), { waitUntil: "domcontentloaded" });
        } catch (error) {
          if (
            !(error instanceof Error) ||
            !/Navigation to .* is interrupted by another navigation/.test(error.message)
          ) {
            throw error;
          }
          // Reset recovery can complete its own same-URL navigation while the
          // test requests a reload. Accept that replacement only if it creates
          // a new document; the persistence assertions below still run after it.
          await expect.poll(
            () => recoveredPeer.evaluate(() => performance.timeOrigin),
            {
              timeout: 15_000,
              message: "recovery navigation did not replace the page after reload was interrupted",
            },
          ).not.toBe(documentBeforeReload);
        }
        await recoveredPeer.getByTestId("tab-run").waitFor({ state: "attached" });
        expect(await recoveredPeer.evaluate(() => performance.timeOrigin))
          .not.toBe(documentBeforeReload);
        await expect.poll(
          () => session.localRunExists("device-b", runId),
          { timeout: 15_000, message: "device-b re-adopted pre-reset state after reload" },
        ).toBe(false);

        const final = await session.getToday("device-a", today());
        const finalDay = final.dayState as SyncPayload["dayState"];
        const finalValues = final.runValues as Record<string, unknown> | undefined;
        expect(finalDay.runs.some((run) => run.id === runId), "server resurrected reset run")
          .toBe(false);
        expect(finalValues?.[runId], "server resurrected reset run values").toBeUndefined();
      });
    } finally {
      await session.close();
    }
  });
});
