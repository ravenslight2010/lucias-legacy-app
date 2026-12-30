import { describe, expect, it } from "vitest";
import type { MixedImportItem } from "./mixedImportQueue";
import { restoredItems } from "./mixedImportStore";

describe("restoring a saved import review", () => {
  it("never shows an interrupted save as still running or finished", () => {
    const items = [{ status: "applying" }, { status: "reviewing" }, { status: "queued" }] as unknown as MixedImportItem[];
    expect(restoredItems(items).map((item) => item.status)).toEqual(["uncertain", "queued", "queued"]);
  });
});
