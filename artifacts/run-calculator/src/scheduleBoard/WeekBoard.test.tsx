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

function renderBoard(canEdit: boolean) {
  return render(
    <WeekBoard
      today="2026-12-21"
      canEdit={canEdit}
      productionStart="07:00"
      lineStopTarget="19:15"
      senderId="t"
      onMoveRun={async () => true}
      onClose={() => {}}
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
});
