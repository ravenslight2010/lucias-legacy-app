import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelledDocumentMessage } from "./breakPlanningEvidence.ts";

const navigationError =
  "Fetch API cannot load http://127.0.0.1:5000/api/sync/today due to access control checks.";

test("opaque response origins do not break WebKit navigation-error classification", () => {
  assert.equal(cancelledDocumentMessage({
    webkit: true,
    text: navigationError,
    successfulOrigins: new Set(["null", "about:blank", "data:text/html,document"]),
    navigationPaths: new Set(["/api/sync/today"]),
    duringReload: false,
  }), undefined);
});

test("classifies only an observed HTTP origin and exact navigation path", () => {
  assert.equal(cancelledDocumentMessage({
    webkit: true,
    text: navigationError,
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set(["/api/sync/today"]),
    duringReload: false,
  }), "/api/sync/today");
});

test("classifies the observed run-template navigation path", () => {
  assert.equal(cancelledDocumentMessage({
    webkit: true,
    text: "Fetch API cannot load http://127.0.0.1:5000/api/run-templates due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set(["/api/run-templates"]),
    duringReload: false,
  }), "/api/run-templates");
});
