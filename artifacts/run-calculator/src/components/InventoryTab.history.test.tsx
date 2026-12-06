// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { LedgerEntry } from "../inventoryShared";
import { InventoryHistory } from "./InventoryTab";

afterEach(cleanup);

const baseEntry: LedgerEntry = {
  id: 1,
  itemId: 9,
  lotId: null,
  type: "adjust",
  qtyDelta: 3,
  runId: null,
  note: "Count correction",
  actorId: "warehouse-user",
  actorName: "warehouse",
  createdAt: "2026-12-06T10:00:00.000Z",
};

describe("inventory history attribution", () => {
  it("shows the staff username beside an attributed stock correction", () => {
    render(<InventoryHistory history={[baseEntry]} />);

    expect(screen.getByTestId("inventory-history-actor").textContent).toContain("by warehouse");
    expect(screen.getByText(/Count correction/)).toBeTruthy();
  });

  it("keeps older history readable when attribution is unavailable", () => {
    render(
      <InventoryHistory
        history={[{ ...baseEntry, actorId: null, actorName: null, note: "Legacy correction" }]}
      />,
    );

    expect(screen.getByText(/Legacy correction/)).toBeTruthy();
    expect(screen.queryByTestId("inventory-history-actor")).toBeNull();
  });
});
