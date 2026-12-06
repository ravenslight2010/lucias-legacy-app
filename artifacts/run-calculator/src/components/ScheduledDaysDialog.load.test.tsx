// @vitest-environment jsdom
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CalendarPlus, Pencil, Plus, X } from "lucide-react";
import { HomeCtx } from "../contexts/HomeCtx";
import ScheduledDaysDialog from "./ScheduledDaysDialog";

afterEach(() => cleanup());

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
});
