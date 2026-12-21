import { describe, expect, it } from "vitest";
import { scheduleRunListChanged, scheduleRunListChangedForDate } from "./scheduleEditorReconciliation";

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

  it("uses the selected destination date baseline when saving a draft opened on another day", () => {
    const populatedSource = { date: "2030-03-10", runs: [{ id: "run-a" }] };
    const emptyDestination = { date: "2030-03-11", runs: [] };

    expect(scheduleRunListChangedForDate(populatedSource, emptyDestination.date, [])).toBe(true);
    expect(scheduleRunListChangedForDate(emptyDestination, emptyDestination.date, [])).toBe(false);
    expect(scheduleRunListChangedForDate(emptyDestination, emptyDestination.date, [{ id: "new-run" }])).toBe(true);
  });
});
