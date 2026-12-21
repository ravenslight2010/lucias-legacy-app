import { afterEach, describe, expect, it, vi } from "vitest";
import { defaultDayBreaks } from "../dayTimeline";
import { loadScheduleEditorRunBaseline } from "../scheduleEditorReconciliation";
import { loadDeletedItems } from "../storage";
import { DEFAULT_VALUES, type DayState, type SyncPayload } from "../types";
import { saveScheduledDay, type SaveScheduledDayDeps } from "./homeDeferredActions";

describe("saveScheduledDay destination baseline", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("saves the draft opened on populated day A to unchanged empty day B", async () => {
    const formatDate = (date: Date) => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    const today = new Date();
    const sourceDay = new Date(today);
    sourceDay.setDate(sourceDay.getDate() + 1);
    const destinationDay = new Date(today);
    destinationDay.setDate(destinationDay.getDate() + 2);
    const todayDate = formatDate(today);
    const sourceDate = formatDate(sourceDay);
    const destinationDate = formatDate(destinationDay);
    const draftRuns = [{
      id: "run-from-a",
      brand: "Test Brand",
      flavor: "Pepperoni",
      casesNeeded: 1,
    }];
    const openedDayA = { date: sourceDate, runs: [{ id: "run-from-a" }] };
    const fetchSchedulePayload = vi.fn(async (date: string) => ({
      available: true,
      snapshotId: "snapshot-b",
      payload: {
        dayState: { date, runs: [] },
      } as unknown as SyncPayload,
    }));

    const destinationBaseline = await loadScheduleEditorRunBaseline(
      destinationDate,
      todayDate,
      openedDayA.runs,
      fetchSchedulePayload,
    );
    expect(openedDayA.date).toBe(sourceDate);
    expect(destinationBaseline).toEqual({ date: destinationDate, runs: [] });

    const browserFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      return url.startsWith("/api/sync/scheduled?")
        ? new Response("[]", { status: 200 })
        : new Response("{}", { status: 200 });
    });
    vi.stubGlobal("fetch", browserFetch);

    await saveScheduledDay({
      buildSyncPayload: vi.fn(() => ({} as SyncPayload)),
      consumeCanonicalSyncWriteResponse: vi.fn(async () => ({
        body: {},
        stale: false,
        recoverableConflict: false,
      })),
      currentRunId: "",
      dayStateRef: {
        current: { date: "2026-12-21", runs: [], currentIndex: 0, resetAt: 0 } as unknown as DayState,
      },
      fetchSchedulePayload,
      form: {} as SaveScheduledDayDeps["form"],
      lastFormRunIdRef: { current: "" },
      pushTodayCanonical: vi.fn(async () => new Response("{}", { status: 200 })),
      resetFieldArrays: vi.fn(),
      scheduleEditorBreaks: defaultDayBreaks(),
      scheduleEditorBaselineLoading: false,
      scheduleEditorDate: destinationDate,
      scheduleEditorLoadedRunsRef: { current: openedDayA.runs },
      scheduleEditorSaveBaselineRef: { current: destinationBaseline },
      scheduleEditorRuns: draftRuns,
      scheduleEditorRunValues: {
        "run-from-a": { ...DEFAULT_VALUES, casesNeeded: 1, pizzasPerCase: 12 },
      },
      setDayState: vi.fn(),
      setScheduleAdvancedRunId: vi.fn(),
      setScheduledDays: vi.fn(),
      setScheduleError: vi.fn(),
      setScheduleSaving: vi.fn(),
      setScheduleView: vi.fn(),
    } as unknown as SaveScheduledDayDeps);

    expect(fetchSchedulePayload).toHaveBeenCalledTimes(2);
    expect(fetchSchedulePayload).toHaveBeenNthCalledWith(1, destinationDate);
    expect(fetchSchedulePayload).toHaveBeenNthCalledWith(2, destinationDate);
    expect(browserFetch).toHaveBeenCalledTimes(2);
    const putCall = browserFetch.mock.calls[0];
    expect(String(putCall?.[0])).toContain(`/api/sync/${destinationDate}?`);
    const requestBody = JSON.parse(String(putCall?.[1]?.body)) as {
      payload: { dayState: { date: string; runs: { id: string; brand: string; flavor: string }[] } };
    };
    expect(requestBody.payload.dayState.date).toBe(destinationDate);
    expect(requestBody.payload.dayState.runs).toEqual([{
      id: "run-from-a",
      brand: "Test Brand",
      flavor: "Pepperoni",
    }]);
    expect(draftRuns).toHaveLength(1);
  });

  it("preserves a peer's pending run when the editor never displayed it", async () => {
    const formatDate = (date: Date) => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0"),
    ].join("-");
    const todayDate = formatDate(new Date());
    const displayedRun = { id: "run-a", brand: "Test Brand", flavor: "Pepperoni" };
    const peerRun = { id: "run-b", brand: "Other Brand", flavor: "Cheese" };
    const draftRuns = [
      { ...displayedRun, casesNeeded: 1 },
      { id: "run-c", brand: "New Brand", flavor: "Crust", casesNeeded: 1 },
    ];
    const liveDay = {
      date: todayDate,
      runs: [displayedRun, peerRun],
      currentIndex: 0,
      breaks: defaultDayBreaks(),
      resetAt: 0,
    } as unknown as DayState;
    const buildSyncPayload = vi.fn((dayState: DayState) => ({
      dayState,
      deletedItems: loadDeletedItems(),
    } as unknown as SyncPayload));
    const pushTodayCanonical = vi.fn(async () => new Response("{}", { status: 200 }));

    await saveScheduledDay({
      buildSyncPayload,
      consumeCanonicalSyncWriteResponse: vi.fn(async () => ({
        body: {},
        stale: false,
        recoverableConflict: false,
      })),
      currentRunId: "run-a",
      dayStateRef: { current: liveDay },
      fetchSchedulePayload: vi.fn(async () => ({
        available: true,
        payload: null,
        snapshotId: "unused",
      })),
      form: { reset: vi.fn() } as unknown as SaveScheduledDayDeps["form"],
      lastFormRunIdRef: { current: "run-a" },
      pushTodayCanonical,
      resetFieldArrays: vi.fn(),
      scheduleEditorBreaks: defaultDayBreaks(),
      scheduleEditorBaselineLoading: false,
      scheduleEditorDate: todayDate,
      scheduleEditorLoadedRunsRef: { current: [displayedRun] },
      scheduleEditorSaveBaselineRef: { current: { date: todayDate, runs: [displayedRun, peerRun] } },
      scheduleEditorRuns: draftRuns,
      scheduleEditorRunValues: {
        "run-a": { ...DEFAULT_VALUES, casesNeeded: 1, pizzasPerCase: 12 },
        "run-c": { ...DEFAULT_VALUES, casesNeeded: 1, pizzasPerCase: 12 },
      },
      setDayState: vi.fn(),
      setScheduleAdvancedRunId: vi.fn(),
      setScheduledDays: vi.fn(),
      setScheduleError: vi.fn(),
      setScheduleSaving: vi.fn(),
      setScheduleView: vi.fn(),
    } as unknown as SaveScheduledDayDeps);

    expect(pushTodayCanonical).toHaveBeenCalledOnce();
    const payload = buildSyncPayload.mock.results[0]?.value as SyncPayload | undefined;
    expect(payload?.dayState?.runs.map((run) => run.id)).toEqual(["run-a", "run-c", "run-b"]);
    expect(payload?.deletedItems?.runs ?? []).not.toContain("run-b");
    expect(loadDeletedItems().runs ?? []).not.toContain("run-b");
  });
});
