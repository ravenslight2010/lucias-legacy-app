// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  fetchQualityChecks: vi.fn(),
  recordManualQualityCheck: vi.fn(),
}));

vi.mock("../useRole", () => ({
  useMe: () => ({ hasCapability: () => true }),
}));

vi.mock("../inventoryShared", async (importOriginal) => {
  const original = await importOriginal<typeof import("../inventoryShared")>();
  return { ...original, ...mocks };
});

import QualityHistoryTab from "./QualityHistoryTab";

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

const renderTab = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <QualityHistoryTab />
    </QueryClientProvider>,
  );
};

const fill = () => {
  fireEvent.change(screen.getByLabelText("Product type"), { target: { value: "crust" } });
  fireEvent.change(screen.getByLabelText("Result"), { target: { value: "fail" } });
  fireEvent.change(screen.getByLabelText("Notes (optional)"), { target: { value: " Undersized " } });
  fireEvent.click(screen.getByRole("button", { name: "Save check" }));
};

describe("Quality History manual entry", () => {
  it("saves the entry, reloads the list and shows it without generated-text labels", async () => {
    mocks.fetchQualityChecks.mockResolvedValueOnce([]).mockResolvedValue([{
      id: 1, productType: "crust", status: "fail", confidence: 0, summary: "", issues: [],
      notes: "Undersized", thumbnail: null, reviewerName: "Manager",
      createdAt: "2026-12-30T12:00:00.000Z",
    }]);
    mocks.recordManualQualityCheck.mockResolvedValue({});
    renderTab();

    fill();

    expect(await screen.findByText("Undersized")).toBeTruthy();
    expect(mocks.recordManualQualityCheck.mock.calls[0][0]).toEqual({
      productType: "crust", status: "fail", notes: "Undersized",
    });
    expect(screen.queryByText(/conf\./)).toBeNull();
    expect(screen.queryByText("Unverified generated assessment")).toBeNull();
  });

  it("keeps the typed entry when saving fails", async () => {
    mocks.fetchQualityChecks.mockResolvedValue([]);
    mocks.recordManualQualityCheck.mockRejectedValue(new Error("offline"));
    renderTab();

    fill();

    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect((screen.getByLabelText("Notes (optional)") as HTMLTextAreaElement).value).toBe(" Undersized ");
  });
});
