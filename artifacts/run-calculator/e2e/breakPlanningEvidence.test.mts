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

test("classifies the exact master-data bootstrap path only during navigation", () => {
  const input = {
    webkit: true,
    text: "Fetch API cannot load http://127.0.0.1:5000/api/master-data/bootstrap due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set<string>(),
    duringReload: true,
  };
  assert.equal(cancelledDocumentMessage(input), "/api/master-data/bootstrap");
  assert.equal(cancelledDocumentMessage({ ...input, duringReload: false }), undefined);
});

test("classifies the exact applicator evidence read only with navigation proof", () => {
  const input = {
    webkit: true,
    text: "Fetch API cannot load http://127.0.0.1:5000/api/applicator-batch-evidence?limit=500 due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set(["/api/applicator-batch-evidence"]),
    duringReload: false,
  };
  assert.equal(cancelledDocumentMessage(input), "/api/applicator-batch-evidence");
  assert.equal(cancelledDocumentMessage({ ...input, navigationPaths: new Set() }), undefined);
});

test("classifies the exact signed-in session probe path", () => {
  assert.equal(cancelledDocumentMessage({
    webkit: true,
    text: "Fetch API cannot load http://127.0.0.1:5000/api/me due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set(["/api/me"]),
    duringReload: false,
  }), "/api/me");
});

test("classifies the duplicate-review read only for the exact observed origin and path", () => {
  const input = {
    webkit: true,
    text: "Fetch API cannot load http://127.0.0.1:5000/api/duplicate-reviews due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set(["/api/duplicate-reviews"]),
    duringReload: false,
  };
  assert.equal(cancelledDocumentMessage(input), "/api/duplicate-reviews");
  assert.equal(cancelledDocumentMessage({
    ...input,
    successfulOrigins: new Set(["http://127.0.0.2:5000"]),
  }), undefined);
  assert.equal(cancelledDocumentMessage({
    ...input,
    navigationPaths: new Set(["/api/duplicate-reviews/resolve"]),
  }), undefined);
});

test("classifies the merged-away read only during an observed navigation", () => {
  const input = {
    webkit: true,
    text: "Fetch API cannot load http://127.0.0.1:5000/api/merged-away due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:5000"]),
    navigationPaths: new Set<string>(),
    duringReload: true,
  };
  assert.equal(cancelledDocumentMessage(input), "/api/merged-away");
  assert.equal(cancelledDocumentMessage({
    ...input,
    duringReload: false,
  }), undefined);
});

test("leaves native Fetch untouched in WebKit diagnostics", () => {
  const recorderArguments: unknown[] = [];
  const frame = { url: () => "http://127.0.0.1:5000/" };
  const page = {
    url: () => "http://127.0.0.1:5000/",
    mainFrame: () => frame,
    frames: () => [frame],
    on: () => page,
    addInitScript: (_script: unknown, shouldRecordFetch: unknown) => {
      recorderArguments.push(shouldRecordFetch);
      return Promise.resolve();
    },
    evaluate: (_script: unknown, shouldRecordFetch: unknown) => {
      recorderArguments.push(shouldRecordFetch);
      return Promise.resolve();
    },
  } as unknown as Page;

  captureNavigationPageErrors(page, true, []);

  assert.deepEqual(recorderArguments, [false, false]);
});

test("keeps an unproven access-control error visible with same-path evidence", () => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const frame = { url: () => "http://127.0.0.1:5000/" };
  const page = {
    url: () => "about:blank",
    mainFrame: () => frame,
    frames: () => [frame],
    on: (event: string, listener: (...args: unknown[]) => void) => {
      const entries = listeners.get(event) ?? [];
      entries.push(listener);
      listeners.set(event, entries);
      return page;
    },
  } as unknown as Page;
  const errors: string[] = [];
  captureNavigationPageErrors(page, true, errors);
  listeners.get("framenavigated")?.forEach((listener) => listener(frame));

  listeners.get("pageerror")?.forEach((listener) => listener(new Error(navigationError)));

  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /observed path: \/api\/sync\/today/u);
  assert.match(errors[0]!, /same-path request evidence: none observed/u);
});

test("classifies allow-listed WebKit fetch errors during an observed main-frame navigation", () => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const frame = {};
  const page = {
    url: () => "http://127.0.0.1:5000/",
    mainFrame: () => frame,
    frames: () => [frame],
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

  const navigation = {
    url: () => "http://127.0.0.1:5000/reload",
    isNavigationRequest: () => true,
    frame: () => frame,
  } as unknown as Request;
  listeners.get("request")?.forEach((listener) => listener(navigation));
  listeners.get("pageerror")?.forEach((listener) => listener(new Error(navigationError)));

  assert.deepEqual(errors, []);
  assert.deepEqual(classified, ["/api/sync/today"]);
});

test("keeps unlisted WebKit paths visible during a main-frame navigation", () => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const frame = {};
  const page = {
    url: () => "http://127.0.0.1:5000/",
    mainFrame: () => frame,
    frames: () => [frame],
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

  const navigation = {
    url: () => "http://127.0.0.1:5000/reload",
    isNavigationRequest: () => true,
    frame: () => frame,
  } as unknown as Request;
  listeners.get("request")?.forEach((listener) => listener(navigation));
  listeners.get("pageerror")?.forEach((listener) => listener(new Error(
    "Fetch API cannot load http://127.0.0.1:5000/api/unlisted due to access control checks.",
  )));

  assert.equal(errors.length, 1);
  assert.deepEqual(classified, []);
});

test("correlates WebKit errors that arrive before an explicitly cancelled read", () => {
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>();
  const frame = {};
  const page = {
    url: () => "http://127.0.0.1:5000/",
    mainFrame: () => frame,
    frames: () => [frame],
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
  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /\[observed path: \/api\/sync\/today; page origins: opaque or unavailable;/u);
  assert.match(errors[0]!, /\[same-path request evidence: none observed\]/u);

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
    frames: () => [frame],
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

  assert.equal(errors.length, 1);
  assert.match(errors[0]!, /\[observed path: \/api\/sync\/today; page origins: opaque or unavailable;/u);
  assert.match(errors[0]!, /\[same-path request evidence: none observed\]/u);
  assert.deepEqual(classified, []);
});
