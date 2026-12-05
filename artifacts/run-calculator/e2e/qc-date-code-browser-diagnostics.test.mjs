import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isBackgroundWebKitNetworkDiagnostic as classified,
  consumeWebKitUnloadTelemetryDiagnostic as unload,
  consumeAcknowledgedWebKitNavigationWriteDiagnostic as acknowledgedWrite,
} from "./qc-date-code-browser-diagnostics.mjs";

const diagnostic = (path) => ({
  name: "Fetch API cannot load http",
  message: `/127.0.0.1:12345${path} due to access control checks.`,
});

test("classifies only the exact local WebKit background network diagnostic", () => {
  for (const path of ["/api/me", "/app-build.json?check=1", "/api/incidents", "/api/field-checks/observations"]) {
    assert.equal(classified(diagnostic(path), "webkit"), true);
  }
});
test("never excludes QC requests, unexpected JS failures, external origins or another engine", () => {
  for (const path of ["/api/qc/date-code-checks", "/api/qc/date-code-references", "/api/sync/today", "/unknown"]) {
    assert.equal(classified(diagnostic(path), "webkit"), false);
  }
  assert.equal(classified({ ...diagnostic("/api/me"), name: "TypeError" }, "webkit"), false);
  assert.equal(classified({ ...diagnostic("/api/me"), message: "Unhandled exception" }, "webkit"), false);
  assert.equal(classified({ ...diagnostic("/api/me"), message: "/example.com/api/me due to access control checks." }, "webkit"), false);
  assert.equal(classified(diagnostic("/api/me"), "chromium"), false);
});

test("requires an explicit path allowance for a controlled offline sync diagnostic", () => {
  const error = diagnostic("/api/sync/today?today=2026-12-05&epoch=0");
  assert.equal(classified(error, "webkit"), false);
  assert.equal(classified(error, "webkit", ["/api/incidents", "/api/sync/today"]), true);
  assert.equal(classified(error, "chromium", ["/api/sync/today"]), false);
  assert.equal(classified(diagnostic("/api/sync/today-extra"), "webkit", ["/api/sync/today"]), false);
  assert.equal(classified({
    ...error,
    message: "/example.com/api/sync/today due to access control checks.",
  }, "webkit", ["/api/sync/today"]), false);
});

const unloadContext = () => ({
  now: 1_012,
  pageHiddenAt: 1_000,
  origin: "http://127.0.0.1:12345",
  successfulOrigins: new Set(["http://127.0.0.1:12345"]),
  paths: new Set(["/api/incidents", "/api/field-checks/observations"]),
});

test("consumes each exact pagehide telemetry diagnostic only once", () => {
  const context = unloadContext();
  assert.equal(unload(diagnostic("/api/incidents"), "webkit", context), "/api/incidents");
  assert.equal(unload(diagnostic("/api/incidents"), "webkit", context), null);
  assert.equal(unload(diagnostic("/api/field-checks/observations"), "webkit", context), "/api/field-checks/observations");
});

test("never classifies telemetry without a recent recorded pagehide", () => {
  for (const pageHiddenAt of [-Infinity, -1_000, 2_000]) {
    assert.equal(unload(diagnostic("/api/incidents"), "webkit", {
      ...unloadContext(), pageHiddenAt,
    }), null);
  }
});

test("requires the exact successful origin, not just a loopback host", () => {
  for (const origin of ["http://127.0.0.1:23456", "https://127.0.0.1:12345"]) {
    assert.equal(unload(diagnostic("/api/incidents"), "webkit", {
      ...unloadContext(), origin, successfulOrigins: new Set([origin]),
    }), null);
  }
  assert.equal(unload(diagnostic("/api/incidents"), "webkit", {
    ...unloadContext(), successfulOrigins: new Set(),
  }), null);
});

test("keeps save/QC/unknown endpoints and other engine failures visible", () => {
  for (const path of ["/api/sync/today", "/api/qc/date-code-checks", "/unknown"]) {
    const context = unloadContext();
    context.paths.add(path);
    assert.equal(unload(diagnostic(path), "webkit", context), null);
  }
  assert.equal(unload(diagnostic("/api/incidents"), "chromium", unloadContext()), null);
  assert.equal(unload({ ...diagnostic("/api/incidents"), name: "TypeError" }, "webkit", unloadContext()), null);
});

const syncPath = "/api/sync/today?today=2026-12-05&epoch=0";
const closingWriteContext = () => ({
  now: 1_020, navigationAt: 1_000, committedAt: 1_050,
  documentGeneration: 1,
  capturedBeforeCommit: true, originWasSuccessful: true, overflowed: false,
  origin: "http://127.0.0.1:12345",
  writes: [{
    url: `http://127.0.0.1:12345${syncPath}`,
    method: "PUT", startedAt: 1_010, status: 200,
    documentGeneration: 1,
  }],
  consumedWrites: new Set(),
});

test("correlates a closing-document error only after its exact write was acknowledged", () => {
  const context = closingWriteContext();
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), "/api/sync/today");
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), null);
  assert.equal(classified(diagnostic(syncPath), "webkit"), false);
});

test("requires a recorded successful-origin unload and an error before document commit", () => {
  for (const change of [
    { navigationAt: -Infinity }, { capturedBeforeCommit: false },
    { originWasSuccessful: false }, { committedAt: Infinity },
    { now: 999 }, { now: 1_051 }, { now: 4_000, committedAt: 5_000 },
    { overflowed: true }, { origin: "http://127.0.0.1:23456" },
  ]) {
    assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", {
      ...closingWriteContext(), ...change,
    }), null);
  }
});

test("never excuses missing, rejected or failed saves", () => {
  for (const status of [null, 0, 199, 300, 401, 403, 409, 500]) {
    const context = closingWriteContext();
    context.writes[0].status = status;
    assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), null);
  }
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", {
    ...closingWriteContext(), writes: [],
  }), null);
});

test("requires the exact URL, method and outgoing request interval", () => {
  for (const change of [
    { method: "GET" }, { startedAt: 999 }, { startedAt: 1_021 },
    { documentGeneration: 0 },
    { url: `http://127.0.0.1:12345${syncPath}1` },
  ]) {
    const context = closingWriteContext();
    Object.assign(context.writes[0], change);
    assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), null);
  }
});

test("accepts a pre-existing write only when actually pending at the observed boundary", () => {
  const context = closingWriteContext();
  context.writes[0].startedAt = 990;
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), null);
  context.writes[0].wasPendingAtBoundary = true;
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), "/api/sync/today");
});

test("does not let one acknowledged write conceal another failed write at the same URL", () => {
  const context = closingWriteContext();
  context.writes.push({ ...context.writes[0], status: 500 });
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "webkit", context), null);
});

test("retains other paths, engines and ordinary application exceptions", () => {
  assert.equal(acknowledgedWrite(diagnostic(syncPath), "chromium", closingWriteContext()), null);
  assert.equal(acknowledgedWrite(diagnostic("/api/incidents"), "webkit", closingWriteContext()), null);
  assert.equal(acknowledgedWrite({
    ...diagnostic(syncPath), name: "TypeError",
  }, "webkit", closingWriteContext()), null);
});
