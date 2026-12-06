import { describe, expect, it, vi } from "vitest";
import { runSharedCatalogWrite } from "./catalogWriteFeedback";

describe("shared catalog write feedback", () => {
  it("reports a rejected write and does not claim it was saved", async () => {
    const reportFailure = vi.fn();
    const error = new Error("Catalog service unavailable");
    await expect(
      runSharedCatalogWrite("Rename", async () => { throw error; }, reportFailure),
    ).resolves.toBe(false);
    expect(reportFailure).toHaveBeenCalledWith("Rename", error);
  });

  it("does not report an error for a confirmed write", async () => {
    const reportFailure = vi.fn();
    await expect(runSharedCatalogWrite("Add", async () => undefined, reportFailure)).resolves.toBe(true);
    expect(reportFailure).not.toHaveBeenCalled();
  });
});
