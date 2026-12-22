import { describe, expect, it, vi } from "vitest";
import { fetchBoardWeek, normalizeBoardDays, orderAfterShift, postFutureReorder } from "./boardData";

describe("normalizeBoardDays", () => {
  it("ignores non-array and malformed input", () => {
    expect(normalizeBoardDays({ error: "nope" })).toEqual([]);
    expect(normalizeBoardDays([{ date: "bad" }, null, { date: "2026-12-21" }])).toHaveLength(1);
  });

  it("fills defaults and keeps crust mode", () => {
    const [day] = normalizeBoardDays([{
      date: "2026-12-21", revision: 3,
      breaks: [{ enabled: true, durationMin: 30 }],
      runs: [{ id: "a", brand: "B", flavor: "F", casesNeeded: 10, mode: "crusts", plan: { freezerTime: 50 } }, { id: "" }],
    }]);
    expect(day.revision).toBe(3);
    expect(day.runs).toHaveLength(1);
    expect(day.runs[0].mode).toBe("crusts");
    expect(day.runs[0].allergen).toBe("none");
    expect(day.runs[0].plan?.freezerTime).toBe(50);
    expect(day.breaks).toEqual([{ enabled: true, durationMin: 30 }]);
  });
});

describe("orderAfterShift", () => {
  it("swaps neighbours and ignores out-of-range moves", () => {
    const runs = [{ id: "a" }, { id: "b" }, { id: "c" }];
    expect(orderAfterShift(runs, 1, -1)).toEqual(["b", "a", "c"]);
    expect(orderAfterShift(runs, 2, 1)).toEqual(["a", "b", "c"]);
  });
});

describe("requests", () => {
  it("asks for the requested range including today", async () => {
    const fetcher = vi.fn(async () => new Response("[]", { status: 200 })) as unknown as typeof fetch;
    await fetchBoardWeek("2026-12-19", "2026-12-21", "2026-12-27", fetcher);
    const url = (fetcher as unknown as ReturnType<typeof vi.fn>).mock.calls[0][0] as string;
    expect(url).toContain("includeToday=1");
    expect(url).toContain("from=2026-12-21");
    expect(url).toContain("to=2026-12-27");
  });

  it("rejects an older schedule response instead of showing its runs as empty", async () => {
    const fetcher = (async () => new Response(JSON.stringify([{ date: "2026-12-22", runCount: 2 }]), {
      status: 200,
    })) as unknown as typeof fetch;
    await expect(fetchBoardWeek("2026-12-21", "2026-12-22", "2026-12-28", fetcher))
      .rejects.toThrow(/missing run details/);
  });

  it("maps a revision conflict to a friendly message", async () => {
    const fetcher = (async () => new Response(JSON.stringify({ code: "SCHEDULE_REVISION_CONFLICT" }), { status: 409 })) as unknown as typeof fetch;
    const msg = await postFutureReorder({ date: "2026-12-22", revision: 1 }, ["a"], "me", fetcher);
    expect(msg).toMatch(/changed/);
  });

  it("returns null on success", async () => {
    const fetcher = (async () => new Response("{}", { status: 200 })) as unknown as typeof fetch;
    expect(await postFutureReorder({ date: "2026-12-22", revision: 1 }, ["a"], "me", fetcher)).toBeNull();
  });

  it("reports an uncertain result when the reorder response is lost", async () => {
    const fetcher = (async () => { throw new Error("connection dropped"); }) as unknown as typeof fetch;
    expect(await postFutureReorder({ date: "2026-12-22", revision: 1 }, ["a"], "me", fetcher))
      .toMatch(/Couldn't confirm whether the reorder was saved/);
  });
});
