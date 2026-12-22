// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WeekBoard from "./WeekBoard";

const plan = {
  pizzasPerCase: 8, approxLineSpeed: 20, crustsPerCycle: 4, cycleSpeed: 30,
  freezerTime: 45, preTunnelMin: 10, postTunnelMin: 10, pressOvenMin: 15, frontlineMin: 10,
};
const days = [
  { date: "2026-12-21", runCount: 2, revision: 4, breaks: [], runs: [
    { id: "a", brand: "Alpha", flavor: "Cheese", casesNeeded: 100, dieType: "12in", allergen: "none", mode: "dough", started: false, plan },
    { id: "b", brand: "Beta", flavor: "Crust", casesNeeded: 50, dieType: "12in", allergen: "egg", mode: "crusts", started: false, plan },
  ] },
];

function renderBoard(
  canEdit: boolean,
  options: { today?: string; refreshKey?: string | number } = {},
) {
  return render(
    <WeekBoard
      today={options.today ?? "2026-12-21"}
      canEdit={canEdit}
      productionStart="07:00"
      lineStopTarget="19:15"
      senderId="t"
      onMoveRun={async () => true}
      onClose={() => {}}
      refreshKey={options.refreshKey}
    />,
  );
}

describe("WeekBoard", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(days), { status: 200 })));
  });
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("shows runs with mode tags and a line stop for the day", async () => {
    renderBoard(true);
    await waitFor(() => expect(screen.getByTestId("board-run-a")).toBeTruthy());
    expect(screen.getByText("Crust")).toBeTruthy();
    expect(screen.getByTestId("board-day-2026-12-21").textContent).toMatch(/Line stop \d{1,2}:\d{2}/);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Week schedule" }));
  });

  it("offers move controls to editors only", async () => {
    renderBoard(true);
    await waitFor(() => expect(screen.getByTestId("board-run-a")).toBeTruthy());
    expect(screen.getAllByLabelText(/to another day/).length).toBeGreaterThan(0);
    cleanup();
    renderBoard(false);
    await waitFor(() => expect(screen.getByTestId("board-run-a")).toBeTruthy());
    expect(screen.queryAllByLabelText(/to another day/)).toHaveLength(0);
    expect(screen.getByText("View only")).toBeTruthy();
  });

  it("reloads after accepted schedule data changes while the board stays open", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(days), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const board = renderBoard(true, { refreshKey: "revision-1" });
    await waitFor(() => expect(screen.getByTestId("board-run-a")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledTimes(1);

    board.rerender(
      <WeekBoard
        today="2026-12-21"
        canEdit
        productionStart="07:00"
        lineStopTarget="19:15"
        senderId="t"
        onMoveRun={async () => true}
        onClose={() => {}}
        refreshKey="revision-2"
      />,
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("does not offer editing controls for past runs and keeps columns printable", async () => {
    renderBoard(true, { today: "2026-12-23" });
    await waitFor(() => expect(screen.getByTestId("board-run-a")).toBeTruthy());
    const pastDay = screen.getByTestId("board-day-2026-12-21");
    expect(pastDay.querySelectorAll('[aria-label*="to another day"]')).toHaveLength(0);
    expect(pastDay.className).toContain("print:flex");
  });

  it("distinguishes missing timing from an empty day", async () => {
    const missingTiming = [{
      date: "2026-12-21", runCount: 2, revision: 4, breaks: [],
      runs: [{
        id: "missing", brand: "Alpha", flavor: "Cheese", casesNeeded: 100,
        dieType: "12in", allergen: "egg", mode: "dough", started: false,
        plan: { pizzasPerCase: 0, approxLineSpeed: 0, crustsPerCycle: 0, cycleSpeed: 0, freezerTime: 0 },
      }, {
        id: "also-missing", brand: "Beta", flavor: "Crust", casesNeeded: 100,
        dieType: "12in", allergen: "none", mode: "dough", started: false,
        plan: { pizzasPerCase: 0, approxLineSpeed: 0, crustsPerCycle: 0, cycleSpeed: 0, freezerTime: 0 },
      }],
    }];
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(missingTiming), { status: 200 })));
    renderBoard(true);
    await waitFor(() => expect(screen.getByTestId("board-run-missing")).toBeTruthy());
    const dayText = screen.getByTestId("board-day-2026-12-21").textContent ?? "";
    expect(dayText).toContain("Timing unavailable");
    expect(dayText).toContain("Changeovers 60m");
    expect(dayText).not.toContain("Nothing planned");
  });
});
