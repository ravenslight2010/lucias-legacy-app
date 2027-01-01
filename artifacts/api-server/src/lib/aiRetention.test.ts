import { afterEach, describe, expect, it, vi } from "vitest";
import { db } from "@workspace/db";
import { applyAiRetentionCleanup } from "./aiRetention";

afterEach(() => vi.restoreAllMocks());

describe("applyAiRetentionCleanup", () => {
  it("reads one query at a time inside its transaction", async () => {
    let active = 0;
    let peak = 0;
    let reads = 0;
    const select = (track: boolean) => () => {
      const query: Record<string, unknown> = {};
      for (const name of ["from", "innerJoin", "where", "orderBy", "limit"]) query[name] = () => query;
      query.then = (resolve: (rows: unknown[]) => void) => {
        if (!track) return resolve([]);
        reads++;
        peak = Math.max(peak, ++active);
        setTimeout(() => { active--; resolve([]); }, 1);
      };
      return query;
    };
    const tx = { execute: vi.fn().mockResolvedValue(undefined), select: select(true) };
    vi.spyOn(db, "transaction").mockImplementation(((run: (t: unknown) => unknown) => run(tx)) as never);
    vi.spyOn(db, "select").mockImplementation(select(false) as never);

    await applyAiRetentionCleanup(new Date("2027-01-01T00:00:00Z"));
    expect(reads).toBe(9);
    expect(peak).toBe(1);
  });
});
