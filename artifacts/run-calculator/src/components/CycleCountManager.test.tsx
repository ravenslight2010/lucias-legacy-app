// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { CycleCountSchedule } from "@workspace/cycle-count";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), save: vi.fn(), remove: vi.fn() }));
vi.mock("../cycleCount", () => ({
  fetchCycleCountSchedules: mocks.fetch,
  saveCycleCountSchedules: mocks.save,
  deleteCycleCountSchedules: mocks.remove,
}));

import CycleCountManager from "./CycleCountManager";

const schedule: CycleCountSchedule = {
  id: "s1", section: "Freezer", cadenceDays: 7, lastCountedAt: null, enabled: true,
};

async function open() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><CycleCountManager /></QueryClientProvider>);
  return {
    name: await screen.findByLabelText<HTMLInputElement>("Section name"),
    days: screen.getByLabelText<HTMLInputElement>("Days between counts"),
  };
}
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });

beforeEach(() => {
  mocks.fetch.mockResolvedValue([schedule]);
  mocks.save.mockImplementation(async (next: CycleCountSchedule[]) => next);
});
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe("CycleCountManager row editing", () => {
  it("saves a renamed section once, after typing ends", async () => {
    const { name } = await open();
    type(name, "Freezer 1");
    type(name, "Freezer 12");
    expect(mocks.save).not.toHaveBeenCalled();
    name.focus();
    fireEvent.keyDown(name, { key: "Enter" });
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    expect(mocks.save).toHaveBeenCalledWith([{ ...schedule, section: "Freezer 12" }]);
  });

  it("restores blanks and skips unchanged values", async () => {
    const { name, days } = await open();
    type(name, "  ");
    fireEvent.blur(name);
    type(days, "");
    fireEvent.blur(days);
    expect([name.value, days.value]).toEqual(["Freezer", "7"]);
    await Promise.resolve();
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it("keeps the count interval at one day or more", async () => {
    const { days } = await open();
    type(days, "0");
    fireEvent.blur(days);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith([{ ...schedule, cadenceDays: 1 }]));
  });

  it("does not undo a rename when the days are edited before it finishes saving", async () => {
    const { name, days } = await open();
    let finish = () => {};
    mocks.save.mockImplementationOnce((next: CycleCountSchedule[]) =>
      new Promise((resolve) => { finish = () => resolve(next); }));
    type(name, "Cooler");
    fireEvent.blur(name);
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(1));
    type(days, "14");
    fireEvent.blur(days);
    finish();
    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2));
    expect(mocks.save).toHaveBeenLastCalledWith([{ ...schedule, section: "Cooler", cadenceDays: 14 }]);
  });

  it("keeps the typed name when saving fails", async () => {
    const { name } = await open();
    mocks.save.mockRejectedValueOnce(new Error("offline"));
    type(name, "Cooler");
    fireEvent.blur(name);
    expect(await screen.findByText(/Could not save the schedule/)).toBeTruthy();
    expect(name.value).toBe("Cooler");
  });
});
