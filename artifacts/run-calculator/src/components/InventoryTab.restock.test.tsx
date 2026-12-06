// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const restock = vi.hoisted(() => vi.fn());
const adjust = vi.hoisted(() => vi.fn());
vi.mock("../inventoryShared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../inventoryShared")>();
  return { ...actual, restockInventory: restock, adjustInventory: adjust };
});

import { adjustInventory, restockInventory, type InventoryItem } from "../inventoryShared";
import { AdjustForm, RestockForm } from "./InventoryTab";

const item = {
  id: 9,
  key: "ingredient:flour",
  name: "Flour",
  category: "ingredient",
  unit: "lbs",
} as InventoryItem;

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("inventory restock form", () => {
  it("keeps the receipt fields when the server rejects the stock receipt", async () => {
    vi.mocked(restockInventory).mockRejectedValue(new Error("Receipt was rejected."));
    const run = async (action: () => Promise<unknown>) => {
      try {
        await action();
        return true;
      } catch {
        return false;
      }
    };
    render(<RestockForm item={item} locations={[]} busy={false} run={run} />);

    fireEvent.change(screen.getByLabelText("Restock quantity for Flour"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Lot number for Flour"), { target: { value: "LOT-7" } });
    fireEvent.change(screen.getByLabelText("Expiration date for Flour"), { target: { value: "2030-02-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));

    await waitFor(() => expect(restockInventory).toHaveBeenCalledOnce());
    expect((screen.getByLabelText("Restock quantity for Flour") as HTMLInputElement).value).toBe("12");
    expect((screen.getByLabelText("Lot number for Flour") as HTMLInputElement).value).toBe("LOT-7");
    expect((screen.getByLabelText("Expiration date for Flour") as HTMLInputElement).value).toBe("2030-02-01");
  });

  it("clears receipt fields only after a confirmed stock receipt", async () => {
    vi.mocked(restockInventory).mockResolvedValue({} as InventoryItem);
    const run = async (action: () => Promise<unknown>) => {
      await action();
      return true;
    };
    render(<RestockForm item={item} locations={[]} busy={false} run={run} />);

    fireEvent.change(screen.getByLabelText("Restock quantity for Flour"), { target: { value: "12" } });
    fireEvent.change(screen.getByLabelText("Lot number for Flour"), { target: { value: "LOT-7" } });
    fireEvent.click(screen.getByRole("button", { name: "Add stock" }));

    await waitFor(() => expect((screen.getByLabelText("Restock quantity for Flour") as HTMLInputElement).value).toBe(""));
    expect(restockInventory).toHaveBeenCalledWith(expect.objectContaining({
      itemKey: "ingredient:flour",
      qty: 12,
      lotNumber: "LOT-7",
    }));
  });

  it("keeps adjustments unavailable without adjustment permission", () => {
    const run = async () => true;
    render(<AdjustForm item={item} busy={false} run={run} canAdjustInventory={false} canReceiveInventory />);

    expect((screen.getByLabelText("Adjustment quantity for Flour") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Adjustment reason for Flour") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Apply adjustment" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("note").textContent).toContain("You can still record received stock");
  });

  it("does not offer receiving to roles that cannot receive stock", () => {
    const run = async () => true;
    render(<AdjustForm item={item} busy={false} run={run} canAdjustInventory={false} canReceiveInventory={false} />);

    const note = screen.getByRole("note").textContent ?? "";
    expect(note).not.toContain("You can still record received stock");
    expect(note).toContain("Receiving stock is done by Warehouse, QC, or a manager");
  });

  it("tells the Inventory role that someone else receives stock", () => {
    const run = async () => true;
    render(<AdjustForm item={item} busy={false} run={run} canAdjustInventory canReceiveInventory={false} />);

    expect(screen.getByRole("note").textContent).toContain("Receiving stock is done by Warehouse, QC, or a manager");
    expect(screen.getByRole("note").textContent).not.toContain("You can still record received stock");
    expect((screen.getByLabelText("Adjustment quantity for Flour") as HTMLInputElement).disabled).toBe(false);
  });

  it("allows permitted staff to record a stock adjustment", async () => {
    vi.mocked(adjustInventory).mockResolvedValue({} as InventoryItem);
    const run = async (action: () => Promise<unknown>) => {
      await action();
      return true;
    };
    render(<AdjustForm item={item} busy={false} run={run} canAdjustInventory canReceiveInventory />);

    fireEvent.change(screen.getByLabelText("Adjustment quantity for Flour"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText("Adjustment reason for Flour"), { target: { value: "Count correction" } });
    fireEvent.click(screen.getByRole("button", { name: "Apply adjustment" }));

    await waitFor(() => expect(adjustInventory).toHaveBeenCalledWith({
      itemId: 9,
      qtyDelta: 3,
      note: "Count correction",
    }));
  });
});
