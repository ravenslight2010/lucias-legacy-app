// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { adoptRestoreGeneration, RESTORE_GENERATION_KEY } from "./databaseRestore";

describe("database restore generation", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("reloads after a newer restore even when no local run data exists", () => {
    expect(adoptRestoreGeneration(3)).toBe(true);
    expect(localStorage.getItem(RESTORE_GENERATION_KEY)).toBe("3");
  });

  it("removes stale run data but preserves unrelated browser settings", () => {
    localStorage.setItem("run-calc-day", "stale");
    localStorage.setItem("theme", "dark");

    expect(adoptRestoreGeneration(4)).toBe(true);
    expect(localStorage.getItem("run-calc-day")).toBeNull();
    expect(localStorage.getItem("theme")).toBe("dark");
  });

  it("does not reload again after adopting the same generation", () => {
    localStorage.setItem(RESTORE_GENERATION_KEY, "5");
    expect(adoptRestoreGeneration(5)).toBe(false);
    expect(localStorage.getItem(RESTORE_GENERATION_KEY)).toBe("5");
  });
});
