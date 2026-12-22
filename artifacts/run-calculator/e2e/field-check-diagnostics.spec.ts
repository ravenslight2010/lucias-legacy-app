import { expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import { observeWebKitResizeEvidence } from "./webkit-resize-observer-evidence";
import { testForRoutedTransport } from "./routed-transport-fixture";
import {
  AuthorizedBrowserFixtures,
  DEFAULT_MANAGER_CAPABILITIES,
  requireIsolatedTestDatabase,
  uniqueTestId,
} from "./isolation";

const test = testForRoutedTransport();
const API_BASE = process.env.PLAYWRIGHT_API_BASE_URL!;
let fixtures: AuthorizedBrowserFixtures;

test.beforeAll(async ({ playwright }) => {
  requireIsolatedTestDatabase("field-check diagnostic manager view");
  fixtures = await AuthorizedBrowserFixtures.create(playwright, API_BASE, process.env.STAFF_SIGNUP_CODE!);
});

test.afterAll(async () => {
  await fixtures?.cleanup();
});

test("manager sees safe sync categories and performance sources from isolated API evidence", async ({
  page,
  request,
  browserName,
}, testInfo) => {
  const resizeEvidence = browserName === "webkit" ? await observeWebKitResizeEvidence(page) : [];
  const browserErrors: string[] = [];
  page.on("pageerror", (error) => browserErrors.push(`${error.name}: ${error.message}`));

  const account = await fixtures.createAccount({
    username: uniqueTestId("field_diagnostics"),
    password: "TestPass123!",
    capabilities: DEFAULT_MANAGER_CAPABILITIES,
    onboardingSeen: true,
  });
  const db = new Client({
    connectionString: requireIsolatedTestDatabase("clear isolated diagnostic fixtures"),
  });
  try {
    await db.connect();
    await db.query("TRUNCATE field_check_observations, field_check_issues");
  } finally {
    await db.end();
  }

  const observedAt = new Date();
  const samples = [
    ...[1, 2, 3].map((failureCode) => ({
      checkName: "sync-acknowledgment",
      metrics: { failureCode },
    })),
    ...[1, 2, 3, 4].map((sourceCode) => ({
      checkName: "performance",
      metrics: { sourceCode, durationMs: 20_000 + sourceCode },
    })),
  ].map((sample, index) => ({
    ...sample,
    observationId: `${uniqueTestId("field_view")}-${index}`,
    checkVersion: "3",
    outcome: "failure",
    observedAt: new Date(observedAt.getTime() - index * 1_000).toISOString(),
    appBuild: "local",
    deviceCategory: "mobile-chrome",
  }));
  const upload = await request.post(`${API_BASE}/api/field-checks/observations`, {
    headers: { Authorization: `Bearer ${account.token}` },
    data: { observations: samples },
  });
  expect(upload.status()).toBe(202);

  const requestReference = randomUUID();
  const requestFailure = await request.post(`${API_BASE}/api/field-checks/observations`, {
    headers: { Authorization: `Bearer ${account.token}` },
    data: {
      observations: [{
        observationId: uniqueTestId("api_request_failure"),
        checkName: "performance",
        checkVersion: "4",
        outcome: "failure",
        observedAt: new Date().toISOString(),
        appBuild: "local",
        deviceCategory: "mobile-chrome",
        metrics: {
          durationMs: 4_023_360,
          sourceCode: 5,
          outcomeCode: 1,
          operationCode: 6,
          backgroundCode: 1,
          httpStatusCode: 500,
        },
        reportedRequestCorrelationId: requestReference,
      }],
    },
  });
  expect(requestFailure.status()).toBe(202);

  const incidentRequestReference = randomUUID();
  const incidentResponse = await request.post(`${API_BASE}/api/incidents`, {
    headers: { Authorization: `Bearer ${account.token}` },
    data: {
      source: "auto_crash",
      screen: "/",
      appPlatform: "web",
      appVersion: "app-build:identified",
      errorMessage: "API 500",
      diagnostics: {
        action: "call_api",
        outcome: "error",
        retryCount: 0,
        connectivity: "online",
        syncState: "unknown",
        signalKind: "api_failure",
        correlationId: incidentRequestReference,
        requestOperationCategory: "sync",
        requestOutcome: "http_server_error",
        requestElapsedMs: 4_023_360,
        requestObservedAt: new Date().toISOString(),
        requestBackgroundInvolvement: "not_observed",
        requestHttpStatus: 500,
      },
    },
  });
  expect(incidentResponse.status()).toBe(200);
  const incidentData = await incidentResponse.json() as {
    incidentId: string;
    correlationId: string;
  };
  expect(incidentData.correlationId).not.toBe(incidentRequestReference);

  const guidanceIncidents: Array<{
    status: 400 | 403 | 409;
    incidentId: string;
  }> = [];
  for (const status of [400, 403, 409] as const) {
    const response = await request.post(`${API_BASE}/api/incidents`, {
      headers: { Authorization: `Bearer ${account.token}` },
      data: {
        source: "auto_crash",
        screen: "/",
        appPlatform: "web",
        appVersion: "app-build:identified",
        errorMessage: `API ${status}`,
        diagnostics: {
          action: "call_api",
          outcome: "error",
          retryCount: 0,
          connectivity: "online",
          syncState: "blocked",
          signalKind: "api_failure",
          correlationId: randomUUID(),
          requestOperationCategory: status === 403 ? "other" : "sync",
          requestRoute: status === 403 ? "other" : "sync_manual_section",
          requestOutcome: "http_client_error",
          ...(status === 400 ? { requestReasonCode: "SYNC_VALIDATION_FAILED" } : {}),
          requestElapsedMs: 150,
          requestBackgroundInvolvement: "not_observed",
          requestHttpStatus: status,
        },
      },
    });
    expect(response.status()).toBe(200);
    const created = await response.json() as { incidentId: string };
    guidanceIncidents.push({ status, incidentId: created.incidentId });
  }

  const recoveryAttempt = await request.post(`${API_BASE}/api/field-checks/observations`, {
    headers: { Authorization: `Bearer ${account.token}` },
    data: {
      observations: [{
        observationId: uniqueTestId("stale_recovery_attempt"),
        checkName: "stale-deployment-recovery",
        checkVersion: "3",
        outcome: "incomplete",
        observedAt: new Date().toISOString(),
        appBuild: "fixture-old-build",
        deviceCategory: "mobile-chrome",
        metrics: {},
      }],
    },
  });
  expect(recoveryAttempt.status()).toBe(202);

  // Keep the V1 browser coverage focused on its supported saved-copy review
  // flow; field-check evidence is manager-readable through the current API.
  const legacyBrandKey = "run-calc-fkv-legacy-review:unowned:run-calc-brands";
  const legacyBrandRaw = JSON.stringify(["Fixture Brand"]);
  const historyKey = "run-calc-history";
  const historyRows = [
    { date: "2026-10-20", runs: [{ id: "fixture-local-only-1" }], runValues: {} },
    { date: "2026-10-21", runs: [{ id: "fixture-local-only-2" }], runValues: {} },
  ];
  const historyRaw = JSON.stringify(historyRows);
  const unrelatedKey = "run-calc-review-fixture-unrelated";
  const unrelatedRaw = "keep-this-unrelated-value";
  const seededMarker = "run-calc-review-fixture-seeded";
  await page.addInitScript(
    ({ legacyBrandKey, legacyBrandRaw, historyKey, historyRaw, unrelatedKey, unrelatedRaw, seededMarker }) => {
      if (sessionStorage.getItem(seededMarker) === "1") return;
      localStorage.setItem(legacyBrandKey, legacyBrandRaw);
      localStorage.setItem(historyKey, historyRaw);
      localStorage.setItem(unrelatedKey, unrelatedRaw);
      sessionStorage.setItem(seededMarker, "1");
    },
    { legacyBrandKey, legacyBrandRaw, historyKey, historyRaw, unrelatedKey, unrelatedRaw, seededMarker },
  );
  await page.context().addCookies([{ name: "rc_auth", value: account.token, url: API_BASE }]);
  await page.goto("/");
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 30_000 });

  const legacyReview = page.getByTestId("factory-directory-review");
  await legacyReview.locator("details > summary").click();
  await expect(legacyReview).toContainText("1 saved facility-list edits need review");
  await expect(legacyReview).toContainText("Currently in use");
  await expect(legacyReview).toContainText("Saved copy on this device");
  await expect(legacyReview).toContainText("Fixture Brand");
  const legacyRemoval = page.waitForEvent("dialog").then((dialog) => dialog.accept());
  await legacyReview.getByRole("button", { name: "Remove saved copy from this device" }).click();
  await legacyRemoval;
  await expect(legacyReview.locator("details")).toHaveCount(0);
  await expect(legacyReview.getByRole("status")).toHaveText("Saved copy removed from this device.");
  expect(await page.evaluate((key) => localStorage.getItem(key), legacyBrandKey)).toBeNull();

  const retainedReview = page.getByTestId("shared-records-status");
  await expect(retainedReview).toContainText("Older device history");
  await retainedReview.locator("details > summary").click();
  await expect(retainedReview).toContainText("Item 1 of 2 on this device. Date: 2026-10-20.");
  await expect(retainedReview).toContainText("Item 2 of 2 on this device. Date: 2026-10-21.");
  await expect(retainedReview).not.toContainText("run-calc-history");
  const historyItem = retainedReview.getByRole("listitem").filter({
    hasText: "Item 1 of 2 on this device. Date: 2026-10-20.",
  });
  const historyRemoval = page.waitForEvent("dialog").then((dialog) => dialog.accept());
  await historyItem.getByRole("button", { name: "Remove this saved copy from this device" }).click();
  await historyRemoval;
  await expect(historyItem).toHaveCount(0);
  expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), historyKey)) ?? "null"))
    .toEqual([historyRows[1]]);
  expect(await page.evaluate((key) => localStorage.getItem(key), unrelatedKey)).toBe(unrelatedRaw);
  await page.reload();
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 30_000 });
  await expect(page.getByTestId("shared-records-status"))
    .toContainText("Saved record on this device. Date: 2026-10-21.");
  await expect(page.getByTestId("shared-records-status")).not.toContainText("2026-10-20");
  expect(await page.evaluate((key) => localStorage.getItem(key), unrelatedKey)).toBe(unrelatedRaw);

  // Keep deterministic fixture assertions separate from app-generated
  // performance evidence observed while this browser test opens the UI.
  const reportResponse = await request.get(
    `${API_BASE}/api/field-checks?appBuild=local&deviceCategory=mobile-chrome`,
    {
      headers: { Authorization: `Bearer ${account.token}` },
    },
  );
  expect(reportResponse.status()).toBe(200);
  const report = await reportResponse.json() as {
    checks: Array<{
      name: string;
      failureCount: number;
      incompleteCount: number;
      recentFailures: Array<{
        outcome: string;
        metrics: Record<string, number>;
        reportedRequestCorrelationId?: string;
      }>;
    }>;
  };
  const performance = report.checks.find((check) => check.name === "performance");
  const sync = report.checks.find((check) => check.name === "sync-acknowledgment");
  expect(performance?.recentFailures).toEqual(expect.arrayContaining([
    expect.objectContaining({ metrics: { sourceCode: 4, durationMs: 20_004 } }),
    expect.objectContaining({
      reportedRequestCorrelationId: requestReference,
      metrics: expect.objectContaining({ sourceCode: 5, outcomeCode: 1, httpStatusCode: 500 }),
    }),
  ]));
  expect(sync?.recentFailures.map((failure) => failure.metrics.failureCode))
    .toEqual(expect.arrayContaining([1, 2, 3]));
  const recoveryResponse = await request.get(
    `${API_BASE}/api/field-checks?appBuild=fixture-old-build&deviceCategory=mobile-chrome`,
    { headers: { Authorization: `Bearer ${account.token}` } },
  );
  expect(recoveryResponse.status()).toBe(200);
  const recoveryReport = await recoveryResponse.json() as {
    checks: Array<{ name: string; incompleteCount: number }>;
  };
  const staleRecovery = recoveryReport.checks.find((check) => check.name === "stale-deployment-recovery");
  expect(staleRecovery).toMatchObject({ incompleteCount: 1 });
  const reportText = JSON.stringify(report);
  expect(Buffer.byteLength(reportText)).toBeLessThan(64_000);
  expect(reportText).not.toMatch(/Bearer|field_view|field_diagnostics|\/api\/|observationId|userId|clientId|runId/);

  const selectedSamples = Array.from({ length: 7 }, (_, index) => ({
    observationId: `${uniqueTestId("selected_field")}-${index}`,
    checkName: "sync-acknowledgment",
    checkVersion: "3",
    outcome: "failure",
    observedAt: new Date(Date.now() - 120_000 - index * 1_000).toISOString(),
    appBuild: "fixture-build-a",
    deviceCategory: "mobile-safari",
    metrics: { failureCode: 2 },
  }));
  expect((await request.post(`${API_BASE}/api/field-checks/observations`, {
    headers: { Authorization: `Bearer ${account.token}` },
    data: { observations: selectedSamples },
  })).status()).toBe(202);
  const selectedResponse = await request.get(
    `${API_BASE}/api/field-checks?appBuild=fixture-build-a&deviceCategory=mobile-safari`,
    { headers: { Authorization: `Bearer ${account.token}` } },
  );
  expect(selectedResponse.status()).toBe(200);
  const selectedReport = await selectedResponse.json();
  expect(selectedReport.population).toMatchObject({
    appBuild: "fixture-build-a",
    deviceCategory: "mobile-safari",
  });
  expect(selectedReport.checks.find((check: { name: string }) => check.name === "sync-acknowledgment"))
    .toMatchObject({ failureCount: 7, issueStatus: "open" });

  const emptyResponse = await request.get(
    `${API_BASE}/api/field-checks?appBuild=fixture-build-a&deviceCategory=desktop-firefox`,
    { headers: { Authorization: `Bearer ${account.token}` } },
  );
  const emptyReport = await emptyResponse.json();
  expect(emptyResponse.status()).toBe(200);
  expect(emptyReport.checks.find((check: { name: string }) => check.name === "sync-acknowledgment"))
    .toMatchObject({ failureCount: 0, issueStatus: null });

  const invalidFilter = await request.get(
    `${API_BASE}/api/field-checks?appBuild=fixture-build-a&appBuild=fixture-build-b`,
    { headers: { Authorization: `Bearer ${account.token}` } },
  );
  expect(invalidFilter.status()).toBe(400);

  const incidentDetail = await request.get(
    `${API_BASE}/api/incidents/${incidentData.incidentId}`,
    { headers: { Authorization: `Bearer ${account.token}` } },
  );
  expect(incidentDetail.status()).toBe(200);
  const incident = await incidentDetail.json();
  expect(incident.context).toMatchObject({
    requestOperationCategory: "sync",
    requestOutcome: "http_server_error",
    requestHttpStatus: 500,
  });
  expect(incident.context.correlationId).not.toBe(incidentRequestReference);
  for (const { status, incidentId } of guidanceIncidents) {
    const response = await request.get(`${API_BASE}/api/incidents/${incidentId}`, {
      headers: { Authorization: `Bearer ${account.token}` },
    });
    expect(response.status()).toBe(200);
    const guidance = await response.json();
    expect(guidance.context).toMatchObject({
      requestHttpStatus: status,
      requestOutcome: "http_client_error",
    });
  }

  await page.getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menuitem", { name: "Summary", exact: true }).click();
  await expect(page.getByTestId("summary-tools-header")).toBeVisible();
  const managerReads = await page.evaluate(async () => {
    const response = await fetch("/api/field-checks", { cache: "no-store" });
    return {
      status: response.status,
      isJson: response.headers.get("content-type")?.includes("application/json"),
    };
  });
  expect(managerReads).toEqual({ status: 200, isJson: true });

  const restricted = await fixtures.createAccount({
    username: uniqueTestId("field_no_review"),
    password: "TestPass123!",
    capabilities: DEFAULT_MANAGER_CAPABILITIES.filter((capability) => capability !== "review-incidents"),
    onboardingSeen: true,
  });
  const denied = await request.get(`${API_BASE}/api/field-checks`, {
    headers: { Authorization: `Bearer ${restricted.token}` },
  });
  expect(denied.status()).toBe(403);

  await page.context().addCookies([{ name: "rc_auth", value: restricted.token, url: API_BASE }]);
  await page.reload();
  await page.getByTestId("tab-run").waitFor({ state: "attached", timeout: 30_000 });
  const restrictedReads = await page.evaluate(async () => Promise.all(
    ["/api/incidents", "/api/field-checks", "/api/factory-data"].map(async (route) => {
      const response = await fetch(route, { cache: "no-store" });
      return {
        route,
        status: response.status,
        json: response.headers.get("content-type")?.includes("application/json"),
      };
    }),
  ));
  expect(restrictedReads).toEqual([
    { route: "/api/incidents", status: 403, json: true },
    { route: "/api/field-checks", status: 403, json: true },
    { route: "/api/factory-data", status: 200, json: true },
  ]);

  await testInfo.attach("native-resize-evidence.json", {
    body: JSON.stringify({ project: testInfo.project.name, evidence: resizeEvidence }),
    contentType: "application/json",
  });
  expect(browserErrors).toEqual([]);
});
