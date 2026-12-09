/**
 * Department workflow evidence:
 * sign in → start one uniquely-owned run → verify warehouse needs → open QC
 * history → change a manager setting → reload and verify the live run remains.
 *
 * This suite intentionally does not use the destructive global setup from the
 * main Playwright config. The account and run are unique to the test, and no
 * shared live-day rows are deleted.
 */

import { expect, test, type Locator, type Page, type TestInfo } from "@playwright/test";
import { Client } from "pg";
import { selectCanonicalFixtureRun } from "./canonical-run-selection";
import {
  cleanupTestUsers,
  requireIsolatedTestDatabase,
  uniqueTestId,
} from "./isolation";
import {
  dismissOnboardingIfPresent,
  signUpAndHandleOnboarding,
} from "./onboarding";

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const testUsernames = new Set<string>();

function uid(): string {
  return `e2e_departments_${Math.random().toString(36).slice(2, 10)}`;
}

async function installAlertMenuEventProbe(page: Page, item: Locator): Promise<string[]> {
  const events: string[] = [];
  await page.exposeFunction("__alertMenuEventProbe", (type: string) => {
    events.push(type);
  });
  await page.evaluate(() => {
    const probe = (window as Window & {
      __alertMenuEventProbe?: (type: string) => void;
    }).__alertMenuEventProbe;
    const describe = (element: Element, role: string, action: string) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const labelledBy = element.getAttribute("aria-labelledby") ?? "";
      const labelText = labelledBy.split(/\s+/).filter(Boolean)
        .map((id) => document.getElementById(id)?.textContent?.trim() ?? null);
      const ancestors: string[] = [];
      for (let parent = element.parentElement; parent && ancestors.length < 6; parent = parent.parentElement) {
        const parentStyle = getComputedStyle(parent);
        ancestors.push(
          `${parent.tagName.toLowerCase()}#${parent.id}:` +
          `${parent.getAttribute("aria-hidden") ?? "none"}/${parent.hasAttribute("inert")}:` +
          `${parentStyle.display}/${parentStyle.visibility}`,
        );
      }
      probe?.(
        `${role}-dom-${action}:${element.getAttribute("data-state") ?? "none"}:` +
        `${style.display}/${style.visibility}/${style.opacity}/${style.transform}:` +
        `${Math.round(rect.x)},${Math.round(rect.y)},${Math.round(rect.width)},${Math.round(rect.height)}:` +
        `role=${element.getAttribute("role") ?? "none"}:` +
        `hidden=${element.getAttribute("aria-hidden") ?? "none"}:` +
        `modal=${element.getAttribute("aria-modal") ?? "none"}:` +
        `inert=${element.hasAttribute("inert")}:` +
        `labelledby=${labelledBy || "none"}:${JSON.stringify(labelText)}:` +
        `ancestors=${JSON.stringify(ancestors)}:` +
        `${element.textContent?.trim().slice(0, 100) ?? "empty"}`,
      );
    };
    const tracks = '[role="dialog"], [role="menu"]';
    const watchDialog = (element: Element) => {
      element.addEventListener("animationstart", (event) => {
        probe?.(`dialog-animation-start:${(event as AnimationEvent).animationName}`);
      }, true);
      element.addEventListener("animationend", (event) => {
        probe?.(`dialog-animation-end:${(event as AnimationEvent).animationName}`);
      }, true);
      for (const delay of [200, 500, 1_000]) {
        window.setTimeout(() => describe(element, "dialog", `after-${delay}ms`), delay);
      }
    };
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(tracks)) describe(node, node.getAttribute("role") ?? "unknown", "added");
          node.querySelectorAll(tracks).forEach((element) =>
            describe(element, element.getAttribute("role") ?? "unknown", "added"));
          if (node.matches('[role="dialog"]')) watchDialog(node);
          node.querySelectorAll('[role="dialog"]').forEach(watchDialog);
        }
        for (const node of mutation.removedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches(tracks)) describe(node, node.getAttribute("role") ?? "unknown", "removed");
          node.querySelectorAll(tracks).forEach((element) =>
            describe(element, element.getAttribute("role") ?? "unknown", "removed"));
        }
        if (mutation.type === "attributes" && mutation.target instanceof Element &&
            mutation.target.matches(tracks)) {
          describe(
            mutation.target,
            mutation.target.getAttribute("role") ?? "unknown",
            "changed",
          );
        }
      }
    });
    document.querySelectorAll(tracks).forEach((element) =>
      describe(element, element.getAttribute("role") ?? "unknown", "before"));
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state", "aria-hidden"],
    });
  });
  await item.evaluate((element) => {
    const probe = window as Window & {
      __alertMenuEventProbe?: (type: string) => void;
    };
    for (const type of ["pointerdown", "pointerup", "mousedown", "mouseup", "click"]) {
      element.addEventListener(type, () => probe.__alertMenuEventProbe?.(type), true);
    }
  });
  return events;
}

async function expectAlertMenuClosed(
  page: Page,
  testInfo: TestInfo,
  events: string[],
): Promise<void> {
  try {
    await expect(page.locator('[role="menu"]')).toBeHidden({ timeout: 5_000 });
  } catch (error) {
    await testInfo.attach("alert-menu-activation.json", {
      body: JSON.stringify({ events, menuAssertion: String(error) }, null, 2),
      contentType: "application/json",
    });
    throw error;
  }
  await testInfo.attach("alert-menu-activation.json", {
    body: JSON.stringify({ events, menuAssertion: "passed" }, null, 2),
    contentType: "application/json",
  });
}

test.beforeAll(async () => {
  await requireIsolatedTestDatabase("department workflow browser check");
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

async function signUp(page: Page, username: string): Promise<void> {
  await signUpAndHandleOnboarding(page, username, PASSWORD, {
    signupCode: SIGNUP_CODE,
  });
}

async function dismissOnboarding(page: Page): Promise<void> {
  await dismissOnboardingIfPresent(page);
}

async function promoteToManager(username: string): Promise<void> {
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    const result = await db.query(
      `UPDATE user_roles
       SET role = 'manager', updated_at = NOW()
       WHERE user_id = (SELECT id FROM users WHERE username = $1)`,
      [username],
    );
    if (result.rowCount !== 1) {
      throw new Error(`Could not promote isolated test user "${username}" to manager`);
    }
  } finally {
    await db.end().catch(() => {});
  }
}

async function seedPendingRun(page: Page): Promise<string> {
  const runId = uniqueTestId("department_run");
  await page.evaluate(() => {
    const keys = Array.from({ length: localStorage.length }, (_, index) =>
      localStorage.key(index),
    );
    for (const key of keys) {
      if (key?.startsWith("run-calc-run-")) localStorage.removeItem(key);
    }
    localStorage.removeItem("run-calc-day");
  });
  await page.addInitScript((id: string) => {
    // Apply this only to the seed reload. Later reloads must preserve the
    // lifecycle written by Start Run and the department navigation checks.
    if (sessionStorage.getItem("department-pending-seed-applied") === "1") return;
    sessionStorage.setItem("department-pending-seed-applied", "1");
    localStorage.setItem(
      "run-calc-day",
      JSON.stringify({
        date: new Date().toISOString().slice(0, 10),
        runs: [{
          id,
          brand: "Department",
          flavor: "Navigation",
          casesNeeded: 1,
          seeded: false,
        }],
        currentIndex: 0,
        // Do not create a same-day reset boundary in the disposable fixture;
        // the app's normal reset scheduler owns that value.
        resetAt: 0,
      }),
    );
  }, runId);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          try {
            const day = JSON.parse(localStorage.getItem("run-calc-day") ?? "{}");
            const run = day.runs?.find((candidate: { id?: string }) => candidate.id === id);
            return {
              runId: run?.id ?? null,
              startedAt: run?.startedAt ?? null,
              endedAt: run?.endedAt ?? null,
            };
          } catch {
            return { runId: null, startedAt: null, endedAt: null };
          }
        }, runId),
      { timeout: 10_000 },
    )
    .toEqual({ runId, startedAt: null, endedAt: null });
  return runId;
}

async function openMore(page: Page): Promise<void> {
  const menu = page.getByRole("menu");
  if (await menu.isVisible().catch(() => false)) {
    await expect(menu).toBeHidden({ timeout: 5_000 });
  }
  await page.getByTitle("More").click();
  await expect(menu).toBeVisible();
}

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await page.screenshot({
    path: testInfo.outputPath(`${name}.png`),
  });
}

test("production, warehouse, QC, and management remain connected after navigation", async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === "webkit") test.setTimeout(120_000);
  const username = uid();
  testUsernames.add(username);
  await signUp(page, username);
  await promoteToManager(username);
  const runId = await seedPendingRun(page);

  await dismissOnboarding(page);
  await selectCanonicalFixtureRun(page, runId);
  await expect(page.getByTestId("button-start-run")).toBeVisible();
  await page.getByTestId("button-start-run").click();
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await screenshot(page, testInfo, "01-production-running");

  // Warehouse is fed from the same active run and should identify this exact
  // run rather than showing an unrelated or empty day-state snapshot.
  await page.getByTestId("tab-warehouse").click();
  await expect(page.getByTestId(`warehouse-run-${runId}`)).toContainText(
    /Department[\s\S]*Navigation/,
  );
  await screenshot(page, testInfo, "02-warehouse-shared-run");

  // QC is manager/capability-gated. Reach it through the current QC workflows
  // menu entry and confirm the run-based surface is available.
  await openMore(page);
  await page.getByRole("menuitem", { name: "QC workflows & history" }).click();
  await expect(page.getByTestId("qc-workflow-tab")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Quality checks" })).toBeVisible();
  await screenshot(page, testInfo, "03-qc-history");

  // Change an account-level manager setting through the actual management
  // menu, then verify it survives a full reload. This does not touch run or
  // shared factory data.
  await openMore(page);
  const alertSettingsItem = page.getByRole("menuitem", { name: "Alerts & Floor Mode" });
  const alertMenuEvents = await installAlertMenuEventProbe(page, alertSettingsItem);
  await alertSettingsItem.click();
  await expectAlertMenuClosed(page, testInfo, alertMenuEvents);
  const alertSettingsDialog = page.locator('[role="dialog"]');
  await expect(alertSettingsDialog).toBeVisible();
  await expect(alertSettingsDialog).toHaveAttribute("aria-modal", "true");
  await expect(alertSettingsDialog).toHaveAttribute("aria-labelledby", /.+/);
  const dialogTitleId = await alertSettingsDialog.getAttribute("aria-labelledby");
  expect(dialogTitleId).toBeTruthy();
  await expect(page.locator(`[id="${dialogTitleId}"]`)).toContainText("Alerts & Floor Mode");
  const floorMode = page.getByTestId("switch-floor-mode");
  try {
    await expect(floorMode).toBeVisible();
  } catch (error) {
    await testInfo.attach("alert-settings-dialog.html", {
      body: await alertSettingsDialog.evaluate((element) => element.outerHTML),
      contentType: "text/html",
    });
    throw error;
  }
  await floorMode.scrollIntoViewIfNeeded();
  const before = (await floorMode.getAttribute("aria-checked")) === "true";
  await floorMode.click();
  await expect(floorMode).toHaveAttribute("aria-checked", String(!before));
  await page.keyboard.press("Escape");
  await expect(page.getByTitle("More")).toBeFocused();

  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await expect(page.getByTestId("qc-workflow-tab")).toBeVisible();
  await openMore(page);
  await page.getByRole("menuitem", { name: "Alerts & Floor Mode" }).click();
  await expect(page.getByRole("menu")).toBeHidden();
  await expect(page.getByTestId("switch-floor-mode")).toHaveAttribute("aria-checked", String(!before));
  await screenshot(page, testInfo, "04-manager-setting-after-reload");

  // The live-run provider is still mounted and the same run remains active
  // after the department navigation and reload.
  await page.keyboard.press("Escape");
  await page.getByTestId("tab-run").click();
  await expect(page.getByRole("button", { name: /pause run/i })).toBeVisible();
  await screenshot(page, testInfo, "05-production-after-reload");
});

test("manager can open the Dough recipe editor without an uncaught page error", async ({
  page,
}, testInfo) => {
  const username = uid();
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  testUsernames.add(username);

  await signUp(page, username);
  await promoteToManager(username);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });
  await dismissOnboarding(page);

  await openMore(page);
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  const settings = page.getByRole("dialog", { name: "Manage Lists & Settings" });
  await expect(settings).toBeVisible();
  await settings.getByRole("button", { name: "Recipes", exact: true }).click();

  const doughEditor = settings.getByTestId("dough-recipe-editor");
  await expect(doughEditor).toBeVisible();
  await expect(doughEditor.getByRole("button", { name: "Add Dough Recipe" })).toBeVisible();
  expect(pageErrors).toEqual([]);
  await screenshot(page, testInfo, "manager-dough-recipes");
});