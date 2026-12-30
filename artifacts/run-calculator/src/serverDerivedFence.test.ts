// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  markRunValuesUpdated,
  saveRunValues,
  subscribeRunValuesEditStamps,
} from "./adapters/browserRunPersistence";
import { createServerDerivedFence, withoutAdjustedRunLines } from "./serverDerivedFence";
import { DEFAULT_VALUES } from "./types";

afterEach(() => localStorage.clear());

describe("server-derived fence", () => {
  it("rejects server values until a payload holding the edit is accepted", () => {
    const fence = createServerDerivedFence();
    const builtBeforeEdit = {};
    fence.payloadBuilt(builtBeforeEdit);
    fence.markEdited("run-a");
    // Ticks and other devices keep changing the server while the edit is unsent.
    fence.payloadAccepted(builtBeforeEdit);
    expect(fence.withoutStale({ "run-a": 10, "run-b": 20 })).toEqual({ "run-b": 20 });

    const builtAfterEdit = {};
    fence.payloadBuilt(builtAfterEdit);
    fence.payloadAccepted(builtAfterEdit);
    expect(fence.isStale("run-a")).toBe(false);
  });

  it("does not let a rebased copy clear edits made after its source", () => {
    const fence = createServerDerivedFence();
    fence.markEdited("run-a");
    const sent = {};
    fence.payloadBuilt(sent);
    fence.markEdited("run-b");
    const rebased = {};
    fence.payloadCopied(sent, rebased);
    fence.payloadAccepted(rebased);
    expect(fence.isStale("run-a")).toBe(false);
    expect(fence.isStale("run-b")).toBe(true);
  });

  it("is driven by local edit stamps, not by adopted sync writes", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRunValuesEditStamps(listener);
    saveRunValues("run-a", DEFAULT_VALUES);
    expect(listener).not.toHaveBeenCalled();
    markRunValuesUpdated("run-a");
    expect(listener).toHaveBeenCalledWith("run-a");
    unsubscribe();
  });

  it("uses local math for a run this device adjusts", () => {
    const stored = new Map([["run-a", { casesNeeded: 100 }], ["run-b", { casesNeeded: 50 }]]);
    expect(withoutAdjustedRunLines(
      { "run-a": "server-a", "run-b": "server-b" },
      [
        { runId: "run-a", values: { casesNeeded: 80 } },
        { runId: "run-b", values: stored.get("run-b") },
      ],
      stored,
    )).toEqual({ "run-b": "server-b" });
  });
});
