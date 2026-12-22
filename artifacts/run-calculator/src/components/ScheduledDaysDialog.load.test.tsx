// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CalendarPlus, Pencil, Plus, X } from "lucide-react";
import { HomeCtx } from "../contexts/HomeCtx";
import ScheduledDaysDialog from "./ScheduledDaysDialog";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderDialog(overrides: Record<string, unknown> = {}) {
  const refreshScheduledDays = vi.fn();
  const value = {
    DialogLayerProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
    HOME_DIALOG_OVERLAY_CLASS: "overlay",
    HOME_DIALOG_CARD_SCROLL_CLASS: "dialog-card",
    CalendarPlus,
    Pencil,
    Plus,
    X,
    isManager: false,
    role: "operator",
    scheduleView: "list",
    scheduledDays: [],
    scheduledAttentionState: "unavailable",
    scheduledLoadError: "Couldn't load the latest schedule. Your saved plan has not been changed.",
    refreshScheduledDays,
    todayStr: () => "2030-01-01",
    todayPlannedRunCount: 0,
    scheduleError: null,
    setShowScheduleDialog: vi.fn(),
    openScheduleEditor: vi.fn(),
    ...overrides,
  };
  render(
    <HomeCtx.Provider value={value}>
      <ScheduledDaysDialog />
    </HomeCtx.Provider>,
  );
  return { refreshScheduledDays };
}

describe("scheduled-days load state", () => {
  it("shows a retryable failure rather than the empty-schedule message", () => {
    const { refreshScheduledDays } = renderDialog();

    expect(screen.getByRole("alert").textContent).toContain("saved plan has not been changed");
    expect(screen.getByText("Schedule unavailable")).toBeTruthy();
    expect(screen.queryByText("No days scheduled yet")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(refreshScheduledDays).toHaveBeenCalledOnce();
  });

  it("shows the empty message only after an acknowledged empty load", () => {
    renderDialog({
      scheduledAttentionState: "ready",
      scheduledLoadError: null,
    });

    expect(screen.getByText("No days scheduled yet")).toBeTruthy();
    expect(screen.queryByText("Schedule unavailable")).toBeNull();
  });

  it("reloads the open week board after a live-write acknowledgement", async () => {
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const stableDayState = { runs: [], breaks: [] };
    const stableScheduledDays: never[] = [];
    const stableRunValuesById = new Map();
    const value = (scheduleWriteAcknowledgementVersion: number) => ({
      DialogLayerProvider: ({ children }: { children: ReactNode }) => <>{children}</>,
      HOME_DIALOG_OVERLAY_CLASS: "overlay",
      HOME_DIALOG_CARD_SCROLL_CLASS: "dialog-card",
      scheduleView: "board",
      canManageFactorySettings: true,
      scheduleWriteAcknowledgementVersion,
      scheduledDays: stableScheduledDays,
      runValuesById: stableRunValuesById,
      dayState: stableDayState,
      todayStr: () => "2030-01-01",
      productionStartTime: "07:00",
      getLineStopTime: () => "19:15",
      clientId: { current: "test" },
      setShowScheduleDialog: vi.fn(),
      setScheduleView: vi.fn(),
      performScheduleMove: vi.fn(async () => true),
      moveRun: vi.fn(),
      openScheduleEditor: vi.fn(),
    });
    const board = render(
      <HomeCtx.Provider value={value(1)}>
        <ScheduledDaysDialog />
      </HomeCtx.Provider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    board.rerender(
      <HomeCtx.Provider value={value(2)}>
        <ScheduledDaysDialog />
      </HomeCtx.Provider>,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});
