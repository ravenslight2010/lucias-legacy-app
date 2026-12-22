// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useWeekSchedule } from "./useWeekSchedule";

describe("useWeekSchedule", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("does not let a stale reload replace the selected week", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), "http://localhost");
      const from = url.searchParams.get("from");
      return new Response(JSON.stringify([{
        date: from,
        revision: 1,
        breaks: [],
        runs: [],
      }]), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { result } = renderHook(() => useWeekSchedule("2026-12-21"));
    await waitFor(() => expect(result.current.days.has("2026-12-21")).toBe(true));
    const staleReload = result.current.reload;

    act(() => result.current.goToWeek("2026-12-28"));
    await waitFor(() => expect(result.current.days.has("2026-12-28")).toBe(true));
    await act(async () => staleReload());

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([...result.current.days.keys()]).toEqual(["2026-12-28"]);
  });
});
