import { afterEach, expect, it, vi } from "vitest";
import { fetchMergedAwayNames, saveMergedAwayNames } from "../mergeSuggest";

afterEach(() => {
  window.dispatchEvent(new Event("pageshow"));
  vi.unstubAllGlobals();
});

it("cancels document reads but preserves writes, restored pages and real errors", async () => {
  const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () =>
    new Response(JSON.stringify({ names: ["Retired ingredient"] }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetchMock);
  await expect(fetchMergedAwayNames()).resolves.toEqual(["Retired ingredient"]);
  const firstSignal = fetchMock.mock.calls[0][1]?.signal;
  expect(firstSignal?.aborted).toBe(false);

  window.dispatchEvent(new Event("pagehide"));
  expect(firstSignal?.aborted).toBe(true);
  await expect(fetchMergedAwayNames()).rejects.toMatchObject({ name: "AbortError" });
  expect(fetchMock).toHaveBeenCalledTimes(1);

  // This scope must never cancel a durable tombstone save on document exit.
  await saveMergedAwayNames(["Retired ingredient"]);
  expect(fetchMock.mock.calls[1][1]).toMatchObject({ method: "POST" });
  expect(fetchMock.mock.calls[1][1]?.signal).toBeUndefined();

  window.dispatchEvent(new Event("pageshow"));
  await expect(fetchMergedAwayNames()).resolves.toEqual(["Retired ingredient"]);
  const restoredSignal = fetchMock.mock.calls[2][1]?.signal;
  expect(restoredSignal).not.toBe(firstSignal);
  expect(restoredSignal?.aborted).toBe(false);

  fetchMock.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  await expect(fetchMergedAwayNames()).rejects.toThrow("List merged-away failed (503)");
});
