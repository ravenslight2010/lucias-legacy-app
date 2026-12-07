import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cancelledDocumentMessage,
  captureNavigationPageErrors,
} from "./breakPlanningEvidence.ts";
import type { Page, Request } from "@playwright/test";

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

test("correlates WebKit errors that arrive before an explicitly cancelled read", () => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const frame = {};
  const page = {
    url: () => "http://127.0.0.1:5000/",
    mainFrame: () => frame,
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const entries = listeners.get(event) ?? [];
      entries.push(listener);
      listeners.set(event, entries);
      return page;
    },
  } as unknown as Page;
  const errors: string[] = [];
  const classified: string[] = [];
  captureNavigationPageErrors(page, true, errors, classified);

  const request = {
    url: () => "http://127.0.0.1:5000/api/sync/today?today=2030-01-01",
    method: () => "GET",
    failure: () => ({ errorText: "Load request cancelled" }),
    isNavigationRequest: () => false,
    frame: () => frame,
  } as unknown as Request;
  listeners.get("pageerror")?.forEach((listener) => listener(new Error(navigationError)));
  assert.deepEqual(errors, [navigationError]);

  listeners.get("requestfailed")?.forEach((listener) => listener(request));
  assert.deepEqual(errors, []);
  assert.deepEqual(classified, ["/api/sync/today"]);
});

test("does not correlate a WebKit error with a cancelled request to another path", () => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const frame = {};
  const page = {
    url: () => "http://127.0.0.1:5000/",
    mainFrame: () => frame,
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const entries = listeners.get(event) ?? [];
      entries.push(listener);
      listeners.set(event, entries);
      return page;
    },
  } as unknown as Page;
  const errors: string[] = [];
  const classified: string[] = [];
  captureNavigationPageErrors(page, true, errors, classified);

  const request = {
    url: () => "http://127.0.0.1:5000/api/brand-profiles",
    method: () => "GET",
    failure: () => ({ errorText: "Load request cancelled" }),
    isNavigationRequest: () => false,
    frame: () => frame,
  } as unknown as Request;
  listeners.get("pageerror")?.forEach((listener) => listener(new Error(navigationError)));
  listeners.get("requestfailed")?.forEach((listener) => listener(request));

  assert.deepEqual(errors, [navigationError]);
  assert.deepEqual(classified, []);
});
