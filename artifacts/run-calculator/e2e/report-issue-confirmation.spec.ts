import { expect, test, type Page } from "@playwright/test";
import { Client } from "pg";
import {
  AuthorizedBrowserFixtures,
  cleanupTestUsers,
  requireDedicatedTestDatabase,
  requireIsolatedTestDatabase,
  uniqueTestId,
} from "./isolation";
import { requireLocalFixtureApiOrigin } from "./isolatedApiOrigin";
import { signUpAndHandleOnboarding } from "./onboarding";

// The retry test injects a request failure with page.route(). Keep a service
// worker from handling the incident request before Playwright can observe it;
// PWA behavior has dedicated coverage elsewhere.
test.use({ serviceWorkers: "block" });

const PASSWORD = "TestPass123!";
const SIGNUP_CODE = process.env.STAFF_SIGNUP_CODE ?? "";
const testUsernames = new Set<string>();
const incidentIds = new Set<string>();

test.beforeAll(() => {
  requireIsolatedTestDatabase("issue report confirmation browser test");
});

test.afterAll(async () => {
  if (!process.env.DATABASE_URL) return;
  const db = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await db.connect();
    if (incidentIds.size > 0) {
      await db.query("DELETE FROM incidents WHERE id = ANY($1::text[])", [
        [...incidentIds],
      ]);
    }
    await cleanupTestUsers(db, testUsernames);
  } finally {
    await db.end().catch(() => {});
  }
});

test("staff can retry a failed issue report without retyping and sees its diagnostic reference", async ({
  page,
}) => {
  const username = uniqueTestId("issue_report");
  testUsernames.add(username);
  await signUpAndHandleOnboarding(page, username, PASSWORD, {
    signupCode: SIGNUP_CODE,
  });
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 25_000 });

  await page.getByTitle("More").click();
  await page.getByRole("menuitem", { name: "Report an issue", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Report an issue" });
  const description = "The Save button did not respond.";
  const descriptionField = dialog.getByPlaceholder(/tapped Save/i);
  await descriptionField.fill(description);

  let rejectNextReport = true;
  await page.route("**/api/incidents", async (route) => {
    if (route.request().method() === "POST" && rejectNextReport) {
      rejectNextReport = false;
      await route.abort("failed");
      return;
    }
    await route.continue();
  });

  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog).toContainText("Couldn't send your report. Please try again.");
  await expect(descriptionField).toHaveValue(description);

  const submission = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      new URL(response.url()).pathname.endsWith("/api/incidents"),
  );
  await dialog.getByRole("button", { name: "Send report" }).click();
  const response = await submission;
  expect(response.status()).toBe(200);
  const result = await response.json() as {
    incidentId: string;
    correlationId: string;
    recurrence: unknown;
  };
  incidentIds.add(result.incidentId);

  await expect(descriptionField).not.toBeVisible();
  await expect(dialog).toContainText("Your report was recorded for manager review.");
  await expect(dialog.locator("code")).toHaveText(result.correlationId);
  await expect(dialog).not.toContainText(/seen before|last time this helped|kind of problem has come up before/i);
  expect(result.recurrence).toBeNull();
});

test("manager reviews a staff issue report and retains the review after reload", async ({
  browser,
  playwright,
  request,
  baseURL,
}, testInfo) => {
  if (!baseURL) throw new Error("Requires the isolated browser runner.");
  const apiOrigin = requireLocalFixtureApiOrigin(
    "manager issue-report review browser verification",
  );
  const fixtures = await AuthorizedBrowserFixtures.create(
    playwright,
    apiOrigin,
    SIGNUP_CODE,
  );
  const databaseUrl = requireDedicatedTestDatabase(
    "manager issue-report review browser verification",
  );
  const createdIncidentIds = new Set<string>();
  const contexts: Array<Awaited<ReturnType<typeof browser.newContext>>> = [];
  let db: Client | null = null;

  const openAuthenticated = async (token: string): Promise<Page> => {
    const context = await browser.newContext({
      viewport: testInfo.project.use.viewport as
        | { width: number; height: number }
        | undefined,
      serviceWorkers: "block",
    });
    contexts.push(context);
    await context.addCookies([
      {
        name: "rc_auth",
        value: token,
        url: new URL(baseURL!).origin,
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);
    const page = await context.newPage();
    await page.goto(baseURL!, { waitUntil: "domcontentloaded" });
    await page.getByTestId("tab-run").waitFor({
      state: "attached",
      timeout: 25_000,
    });
    return page;
  };

  try {
    db = new Client({ connectionString: databaseUrl });
    await db.connect();
    const manager = await fixtures.createAccount({
      username: uniqueTestId("issue_review_manager"),
      password: PASSWORD,
      capabilities: [],
      onboardingSeen: true,
    });
    await fixtures.assignManagerRole(manager);
    const staff = await fixtures.createAccount({
      username: uniqueTestId("issue_review_staff"),
      password: PASSWORD,
      capabilities: [],
      onboardingSeen: true,
    });

    const denied = await request.get(`${apiOrigin}/api/incidents`, {
      headers: staff.cookieHeader,
    });
    expect(denied.status()).toBe(403);

    const description = `Synthetic report for manager review #${uniqueTestId("issue_review").slice(-8)}`;
    const submitted = await request.post(`${apiOrigin}/api/incidents`, {
      headers: staff.cookieHeader,
      data: {
        source: "user_report",
        screen: "Run",
        appPlatform: "web",
        description,
      },
    });
    expect(submitted.status()).toBe(200);
    const report = (await submitted.json()) as {
      incidentId: string;
      correlationId: string;
    };
    createdIncidentIds.add(report.incidentId);

    const managerPage = await openAuthenticated(manager.token);
    await managerPage.getByTitle("More").click();
    await managerPage
      .getByRole("menuitem", { name: "Manager action queue", exact: true })
      .click();
    const queue = managerPage.getByTestId("manager-action-queue");
    await expect(queue).toBeVisible();
    const reportCard = queue
      .locator('[data-testid^="manager-action-queue-item-"]')
      .filter({ hasText: description });
    await expect(reportCard).toHaveCount(1);
    await expect(reportCard).toBeVisible();
    await expect(reportCard).toContainText("Review reported issue");
    await reportCard.getByRole("button", { name: "Details", exact: true }).click();
    await reportCard.getByLabel("Status for Review reported issue").selectOption("resolved");
    await reportCard.getByLabel("Note for Review reported issue").fill("Reviewed in Manager action queue");
    await reportCard.getByRole("button", { name: "Confirm resolved", exact: true }).click();
    await queue.getByLabel("Filter action status").selectOption("resolved");
    await expect(reportCard).toContainText("Reviewed in Manager action queue");

    const incidentResponse = await request.get(
      `${apiOrigin}/api/incidents/${report.incidentId}`,
      { headers: manager.cookieHeader },
    );
    expect(incidentResponse.status()).toBe(200);
    const incidentDetail = await incidentResponse.json() as {
      context: { correlationId: string };
    };
    expect(incidentDetail.context.correlationId).toBe(report.correlationId);

    await managerPage.reload({ waitUntil: "domcontentloaded" });
    await managerPage.getByTestId("tab-run").waitFor({
      state: "attached",
      timeout: 25_000,
    });
    await managerPage.getByTitle("More").click();
    await managerPage
      .getByRole("menuitem", { name: "Manager action queue", exact: true })
      .click();
    const reloadedQueue = managerPage.getByTestId("manager-action-queue");
    await expect(reloadedQueue).toBeVisible();
    await reloadedQueue.getByLabel("Filter action status").selectOption("resolved");
    const reloadedReport = reloadedQueue
      .locator('[data-testid^="manager-action-queue-item-"]')
      .filter({ hasText: description });
    await expect(reloadedReport).toHaveCount(1);
    await expect(reloadedReport).toContainText("Reviewed in Manager action queue");
  } finally {
    for (const context of contexts) {
      await context.close().catch(() => {});
    }
    if (db) {
      try {
        if (createdIncidentIds.size > 0) {
          const ids = [...createdIncidentIds];
          await db.query(
            "DELETE FROM action_items WHERE category = 'incident' AND source_id = ANY($1::text[])",
            [ids],
          );
          await db.query("DELETE FROM incidents WHERE id = ANY($1::text[])", [
            ids,
          ]);
        }
      } finally {
        await db.end().catch(() => {});
      }
    }
    await fixtures.cleanup();
  }
});
