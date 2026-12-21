import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import {
  trackPageErrorsWithReloadProof, verifyReloadDiagnostics,
} from "../../artifacts/run-calculator/e2e/reload-diagnostic-proof.mjs";

function fixture(engine = "webkit", healthy = true, options = {}) {
  const errors = [], attachments = [];
  const page = new EventEmitter();
  page.url = () => "http://127.0.0.1:12345/";
  page.mainFrame = () => page;
  page.evaluate = async (fn, routes) => runInNewContext(`(${fn.toString()})(routes)`, {
    routes, URL, location: { origin: options.origin ?? "http://127.0.0.1:12345" },
    fetch: async (_path, init) => {
      assert.equal(init.cache, "no-store");
      assert.equal(init.credentials, "same-origin");
      if (!healthy) throw new Error("Fresh browser read failed");
      const status = options.status ?? 200;
      return {
        ok: status >= 200 && status < 300, status,
        headers: { get: () => options.contentType ?? "application/json" },
        json: async () => {
          if (options.badJson) throw new Error("Invalid JSON");
          return {};
        },
      };
    },
  });
  const info = {
    project: { use: { defaultBrowserType: engine } },
    attach: async (name, value) => attachments.push({ name, value }),
  };
  trackPageErrorsWithReloadProof(page, errors, info, options.paths ?? ["/api/incidents"]);
  const navigate = () => page.emit("request", {
    url: () => "http://127.0.0.1:12345/",
    method: () => "GET",
    isNavigationRequest: () => true, frame: () => page,
  });
  const diagnostic = {
    name: "Fetch API cannot load http",
    message: "/127.0.0.1:12345/api/incidents due to access control checks.",
  };
  return { errors, attachments, page, info, navigate, diagnostic };
}

test("retains native reload diagnostics with fresh browser-read proof", async () => {
  const f = fixture();
  f.navigate();
  f.page.emit("pageerror", f.diagnostic);
  f.page.emit("domcontentloaded");
  await verifyReloadDiagnostics(f.errors, f.info);
  assert.deepEqual(f.errors, []);
  const proof = JSON.parse(f.attachments[0].value.body.toString());
  assert.equal(proof.events[0].path, "/api/incidents");
  assert.equal(proof.freshBrowserReadProof[0].status, 200);
});

test("a failed fresh browser read remains fatal", async () => {
  const f = fixture("webkit", false);
  f.navigate();
  f.page.emit("pageerror", f.diagnostic);
  await assert.rejects(verifyReloadDiagnostics(f.errors, f.info), /Fresh browser read failed/);
  assert.equal(JSON.parse(f.attachments[0].value.body.toString()).verified, false);
});

test("Chromium retains the identical error even during navigation", async () => {
  const f = fixture("chromium");
  f.navigate();
  f.page.emit("pageerror", f.diagnostic);
  await verifyReloadDiagnostics(f.errors, f.info);
  assert.deepEqual(f.errors, [f.diagnostic.message]);
  assert.equal(f.attachments.length, 0);
});

test("the actual browser proof rejects bad HTTP, content, JSON and origin", async () => {
  for (const options of [
    { status: 403 }, { status: 404 }, { contentType: "text/html" }, { badJson: true },
    { origin: "https://foreign.invalid" },
  ]) {
    const f = fixture("webkit", true, options);
    f.navigate();
    f.page.emit("pageerror", f.diagnostic);
    await assert.rejects(verifyReloadDiagnostics(f.errors, f.info));
    assert.equal(JSON.parse(f.attachments[0].value.body.toString()).verified, false);
  }
});

test("a POST-only diagnostic uses its explicitly configured safe read counterpart", async () => {
  const f = fixture("webkit", true, { paths: [{
    path: "/api/field-checks/observations", readPath: "/api/field-checks",
  }] });
  f.navigate();
  f.page.emit("pageerror", {
    ...f.diagnostic,
    message: "/127.0.0.1:12345/api/field-checks/observations due to access control checks.",
  });
  await verifyReloadDiagnostics(f.errors, f.info);
  assert.deepEqual(f.errors, []);
  const proof = JSON.parse(f.attachments[0].value.body.toString());
  assert.equal(proof.events[0].path, "/api/field-checks/observations");
  assert.equal(proof.freshBrowserReadProof[0].path, "/api/field-checks");
});

test("factory-data reload diagnostics require a fresh same-origin JSON read", async () => {
  const f = fixture("webkit", true, { paths: ["/api/factory-data"] });
  f.navigate();
  f.page.emit("pageerror", {
    ...f.diagnostic,
    message: "/127.0.0.1:12345/api/factory-data due to access control checks.",
  });
  await verifyReloadDiagnostics(f.errors, f.info);
  assert.deepEqual(f.errors, []);
  const proof = JSON.parse(f.attachments[0].value.body.toString());
  assert.equal(proof.events[0].path, "/api/factory-data");
  assert.deepEqual(proof.freshBrowserReadProof, [{
    path: "/api/factory-data", status: 200, json: true,
  }]);
});

test("classifies a late cancellation only for an API read active at navigation", async () => {
  const f = fixture("webkit", true, { paths: [{
    path: "/api/sync/events",
    readPath: "/api/sync/today",
  }] });
  const request = {
    url: () => "http://127.0.0.1:12345/api/sync/events?clientId=private-value",
    method: () => "GET",
    isNavigationRequest: () => false,
    frame: () => f.page,
    failure: () => ({ errorText: "Load request cancelled" }),
  };
  f.page.emit("request", request);
  f.navigate();
  f.page.emit("domcontentloaded");
  f.page.emit("requestfailed", request);
  f.page.emit("pageerror", {
    ...f.diagnostic,
    message: "/127.0.0.1:12345/api/sync/events?clientId=private-value due to access control checks.",
  });
  await verifyReloadDiagnostics(f.errors, f.info);
  assert.deepEqual(f.errors, []);
  const proof = JSON.parse(f.attachments[0].value.body.toString());
  assert.equal(proof.events[0].path, "/api/sync/events");
  assert.equal(proof.freshBrowserReadProof[0].path, "/api/sync/today");
  assert.equal(JSON.stringify(proof).includes("private-value"), false);
});

test("normal-operation diagnostics, genuine JS errors, and Chromium remain fatal", async () => {
  for (const engine of ["chromium", "webkit"]) {
    const f = fixture(engine);
    f.page.emit("pageerror", f.diagnostic);
    f.navigate();
    f.page.emit("pageerror", { name: "TypeError", message: "real JS exception" });
    f.page.emit("domcontentloaded");
    f.page.emit("pageerror", f.diagnostic);
    assert.equal(f.errors.length, 3);
  }
});

test("unlisted paths and foreign origins remain fatal during navigation", () => {
  const f = fixture();
  f.navigate();
  f.page.emit("pageerror", {
    ...f.diagnostic, message: "/127.0.0.1:12345/api/sync/today due to access control checks.",
  });
  f.page.emit("pageerror", {
    ...f.diagnostic, message: "/localhost:12345/api/incidents due to access control checks.",
  });
  assert.equal(f.errors.length, 2);
});

test("unknown request failures add evidence without suppressing unlisted errors", () => {
  const f = fixture();
  const message = "/127.0.0.1:12345/api/sync/events due to access control checks.";
  f.page.emit("requestfailed", {
    url: () => "http://127.0.0.1:12345/api/sync/events?today=2026-12-07",
    method: () => "GET",
    failure: () => ({ errorText: "Load failed" }),
  });
  f.page.emit("pageerror", { ...f.diagnostic, message });
  assert.deepEqual(f.errors, [
    `${message} [failed requests: GET (Load failed)]`,
  ]);
});

test("unclassified reload network evidence is attached without query values", async () => {
  const f = fixture();
  const message =
    "/127.0.0.1:12345/api/sync/events?clientId=private-value due to access control checks.";
  f.navigate();
  f.page.emit("requestfailed", {
    url: () => "http://127.0.0.1:12345/api/sync/events?clientId=private-value",
    method: () => "GET",
    failure: () => ({ errorText: "net::ERR_ABORTED" }),
  });
  f.page.emit("pageerror", { ...f.diagnostic, message });
  await verifyReloadDiagnostics(f.errors, f.info);
  assert.equal(f.errors.length, 1);
  assert.match(f.errors[0], /net::ERR_ABORTED/);
  const evidence = JSON.parse(f.attachments[0].value.body.toString());
  assert.deepEqual(evidence.events, [{
    path: "/api/sync/events",
    pageOrigin: "http://127.0.0.1:12345",
    requestOrigin: "http://127.0.0.1:12345",
    errorName: "Fetch API cannot load http",
    accessControlSuffix: true,
    duringNavigation: true,
    recentFailures: ["GET (net::ERR_ABORTED)"],
  }]);
  assert.equal(JSON.stringify(evidence).includes("private-value"), false);
});
