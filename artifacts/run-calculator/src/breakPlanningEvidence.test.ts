import { describe, expect, it } from "vitest";
import type { Page } from "@playwright/test";
import {
  cancelledDocumentMessage,
  captureNavigationPageErrors,
} from "../e2e/breakPlanningEvidence";

function fakePage() {
  const listeners = new Map<string, Array<(value: unknown) => void>>();
  const mainFrame = {};
  return {
    page: {
      url: () => "http://127.0.0.1:55395/",
      mainFrame: () => mainFrame,
      frames: () => [{ url: () => "http://127.0.0.1:55395/" }],
      on: (event: string, listener: (value: unknown) => void) => {
        const callbacks = listeners.get(event) ?? [];
        callbacks.push(listener);
        listeners.set(event, callbacks);
      },
    } as unknown as Page,
    emit: (event: string, value: unknown) => {
      for (const listener of listeners.get(event) ?? []) listener(value);
    },
  };
}

describe("bounded browser navigation evidence classification", () => {
  const input = {
    webkit: true,
    text: "/127.0.0.1:55395/api/factory-data due to access control checks.",
    successfulOrigins: new Set(["http://127.0.0.1:55395"]),
    navigationPaths: new Set<string>(),
    duringReload: true,
  };
  it("retains the exact cancelled API path even when API and page origins differ", () => {
    expect(cancelledDocumentMessage(input)).toBe("/api/factory-data");
    expect(cancelledDocumentMessage({ ...input, text: "Fetch API cannot load http://127.0.0.1:55395/api/incidents due to access control checks." })).toBe("/api/incidents");
    expect(cancelledDocumentMessage({ ...input, text: "Fetch API cannot load http://127.0.0.1:55395/api/incidents/actionable-count due to access control checks." })).toBe("/api/incidents/actionable-count");
    expect(cancelledDocumentMessage({ ...input, text: "Fetch API cannot load http://127.0.0.1:55395/api/master-data/bootstrap due to access control checks." })).toBe("/api/master-data/bootstrap");
    expect(cancelledDocumentMessage({ ...input, text: "/127.0.0.1:55395/api/sync/auto-track/claim?today=fixture&epoch=0 due to access control checks." })).toBe("/api/sync/auto-track/claim");
  });
  it("requires a known navigation, not merely an access-control message", () => {
    expect(cancelledDocumentMessage({ ...input, duringReload: false })).toBeUndefined();
    expect(cancelledDocumentMessage({ ...input, duringReload: false, navigationPaths: new Set(["/api/factory-data"]) })).toBe("/api/factory-data");
    expect(cancelledDocumentMessage({ ...input, duringReload: false, text: "Fetch API cannot load http://127.0.0.1:55395/api/master-data/bootstrap due to access control checks." })).toBeUndefined();
    expect(cancelledDocumentMessage({ ...input, duringReload: false, navigationPaths: new Set(["/api/master-data/bootstrap"]), text: "Fetch API cannot load http://127.0.0.1:55395/api/master-data/bootstrap due to access control checks." })).toBe("/api/master-data/bootstrap");
    expect(cancelledDocumentMessage({ ...input, duringReload: false, text: "/127.0.0.1:55395/api/sync/auto-track/claim due to access control checks." })).toBeUndefined();
  });
  it("does not hide another origin, engine, path, HTTP error or application error", () => {
    expect(cancelledDocumentMessage({ ...input, successfulOrigins: new Set(["http://127.0.0.1:1"]) })).toBeUndefined();
    expect(cancelledDocumentMessage({ ...input, webkit: false })).toBeUndefined();
    for (const text of [
      "/127.0.0.1:55395/api/sync/other due to access control checks.",
      "/127.0.0.1:55395/api/factory-data-other due to access control checks.",
      "/127.0.0.1:55395/api/incidents/actionable-count-extra due to access control checks.",
      "/127.0.0.1:55395/api/sync/auto-track/claim-extra due to access control checks.",
      "404 GET /api/factory-data",
      "Save failed",
    ]) expect(cancelledDocumentMessage({ ...input, text })).toBeUndefined();
  });

  it("classifies only a recent, explicitly cancelled same-origin GET", () => {
    const source = fakePage();
    const errors: string[] = [];
    const classified: string[] = [];
    captureNavigationPageErrors(source.page, true, errors, classified);
    source.emit("requestfailed", {
      url: () => "http://127.0.0.1:55395/api/incidents",
      method: () => "GET",
      failure: () => ({ errorText: "Load request cancelled" }),
    });
    source.emit("pageerror", {
      message: "/127.0.0.1:55395/api/incidents due to access control checks.",
    });
    expect(errors).toEqual([]);
    expect(classified).toEqual(["/api/incidents"]);

    const unproven = fakePage();
    const unprovenErrors: string[] = [];
    captureNavigationPageErrors(unproven.page, true, unprovenErrors);
    unproven.emit("requestfailed", {
      url: () => "http://127.0.0.1:55395/api/incidents",
      method: () => "GET",
      failure: () => ({ errorText: "net::ERR_CONNECTION_RESET" }),
    });
    unproven.emit("pageerror", {
      message: "/127.0.0.1:55395/api/incidents due to access control checks.",
    });
    expect(unprovenErrors).toHaveLength(1);
    expect(unprovenErrors[0]).toMatch(
      /^at=\d+ \/127\.0\.0\.1:55395\/api\/incidents due to access control checks\./,
    );
    expect(unprovenErrors[0]).toContain("navigation pending: false");
    expect(unprovenErrors[0]).toContain("failed requests: GET (net::ERR_CONNECTION_RESET)");
    expect(unprovenErrors[0]).toContain("same-path request evidence: GET failed");
  });
});
