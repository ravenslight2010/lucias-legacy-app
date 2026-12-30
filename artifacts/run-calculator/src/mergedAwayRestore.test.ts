// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const deleteNames = vi.fn();
vi.mock("./mergeSuggest", () => ({ deleteMergedAwayNames: (names: string[]) => deleteNames(names) }));

import {
  cancelPendingRestores, flushMergedAwayRestores, restoreMergedAwayName, withoutPendingRestores,
} from "./mergedAwayRestore";

describe("restoring a merged-away name", () => {
  beforeEach(() => { localStorage.clear(); deleteNames.mockReset(); });

  it("keeps the name and retries when the server delete fails", async () => {
    deleteNames.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(undefined);
    await expect(restoreMergedAwayName("Mozza")).rejects.toThrow("offline");
    expect(withoutPendingRestores(["mozza", "Other"])).toEqual(["Other"]);
    await flushMergedAwayRestores();
    expect(deleteNames).toHaveBeenLastCalledWith(["Mozza"]);
    expect(withoutPendingRestores(["mozza"])).toEqual(["mozza"]);
  });

  it("lets a newer merge cancel the pending restore", async () => {
    deleteNames.mockRejectedValue(new Error("offline"));
    await expect(restoreMergedAwayName("Mozza")).rejects.toThrow();
    cancelPendingRestores(["mozza"]);
    expect(withoutPendingRestores(["Mozza"])).toEqual(["Mozza"]);
  });
});
