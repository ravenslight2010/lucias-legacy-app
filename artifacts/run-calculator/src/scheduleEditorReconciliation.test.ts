import { describe, expect, it } from "vitest";
import { scheduleRunListChanged } from "./scheduleEditorReconciliation";

describe("scheduleRunListChanged", () => {
  it("accepts the same canonical list", () => {
    expect(scheduleRunListChanged(["a", "b"], [{ id: "a" }, { id: "b" }])).toBe(false);
  });

  it("detects a concurrent reorder, addition, or removal", () => {
    expect(scheduleRunListChanged(["a", "b"], [{ id: "b" }, { id: "a" }])).toBe(true);
    expect(scheduleRunListChanged(["a"], [{ id: "a" }, { id: "b" }])).toBe(true);
    expect(scheduleRunListChanged(["a", "b"], [{ id: "a" }])).toBe(true);
  });

  it("fails closed when a previously loaded list is no longer available", () => {
    expect(scheduleRunListChanged(["a"], null)).toBe(true);
    expect(scheduleRunListChanged([], null)).toBe(false);
  });
});
