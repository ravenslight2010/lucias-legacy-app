// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hydrateFromServer, resetFactoryDataSyncForTests, setFactoryDataIdentity } from "../factoryDataSync";
import { CHANGEOVER_MINUTES_KEY } from "../types";
import { useFactorySettingsState } from "./useFactorySettingsState";

const v3QueueKey = "run-calc-fkv-queue-v3:live%3Amanager";

describe("useFactorySettingsState", () => {
  beforeEach(() => {
    localStorage.clear();
    resetFactoryDataSyncForTests();
    setFactoryDataIdentity("live:manager", true);
    hydrateFromServer({});
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("refreshes an open editor from remote hydration and retains remote fields on a local edit", async () => {
    const remote = { fast: 8, average: 17, sauce: 6, die: 11, allergen: 70 };
    const { result } = renderHook(() => useFactorySettingsState());

    act(() => hydrateFromServer({
      [CHANGEOVER_MINUTES_KEY]: {
        value: remote,
        updatedAt: new Date(Date.now() + 1_000).toISOString(),
      },
    }));
    await waitFor(() => expect(result.current.changeover).toEqual(remote));

    act(() => result.current.updateChangeover({ ...result.current.changeover, fast: 12 }));
    expect(JSON.parse(localStorage.getItem(v3QueueKey) ?? "[]")).toMatchObject([
      { key: CHANGEOVER_MINUTES_KEY, value: { fast: 12, average: 17, sauce: 6, die: 11, allergen: 70 } },
    ]);
  });
});
