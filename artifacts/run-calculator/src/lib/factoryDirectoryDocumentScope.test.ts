import { afterEach, expect, it, vi } from "vitest";
import {
  fetchFactoryData, flushFactoryQueue, hydrateFromServer, putFactoryKey,
  resetFactoryDataSyncForTests, setFactoryDataIdentity,
} from "../factoryDataSync";
import { factoryDirectoryState } from "../factoryDirectory";
import { BRANDS_KEY } from "../types";

afterEach(() => {
  window.dispatchEvent(new Event("pageshow"));
  resetFactoryDataSyncForTests();
  vi.unstubAllGlobals();
});

it("cancels departing-document directory reads, never their independent durable writes", async () => {
  resetFactoryDataSyncForTests();
  setFactoryDataIdentity("live:document-test", true);
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    new Response(JSON.stringify({ data: {} }), { status: 200 }),
  );
  vi.stubGlobal("fetch", fetcher);
  hydrateFromServer(await fetchFactoryData());
  fetcher.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
    init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
  }));
  const pending = fetchFactoryData();
  const readSignal = fetcher.mock.calls[1][1]?.signal;
  const rejection = expect(pending).rejects.toMatchObject({ name: "AbortError" });
  window.dispatchEvent(new Event("beforeunload"));
  await rejection;
  expect(readSignal?.aborted).toBe(true);
  expect(factoryDirectoryState().status).toBe("ready");

  // A cancelled navigation must leave this document able to read again.
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ data: {} }), { status: 200 }));
  await expect(fetchFactoryData()).resolves.toEqual({});
  expect(fetcher.mock.calls[2][1]?.signal?.aborted).toBe(false);
  window.dispatchEvent(new Event("pagehide"));
  await expect(fetchFactoryData()).rejects.toMatchObject({ name: "AbortError" });
  expect(fetcher).toHaveBeenCalledTimes(3);

  fetcher.mockImplementationOnce(async (_url, init) => {
    const command = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({
      value: command.value, updatedAt: new Date(command.updatedAt).toISOString(),
    }), { status: 200 });
  });
  putFactoryKey(BRANDS_KEY, ["Synthetic document brand"]);
  await flushFactoryQueue();
  expect(fetcher.mock.calls[3][1]?.method).toBe("PUT");
  expect(fetcher.mock.calls[3][1]?.signal?.aborted).not.toBe(true);

  window.dispatchEvent(new Event("pageshow"));
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ data: {} }), { status: 200 }));
  await expect(fetchFactoryData()).resolves.toEqual({});
  expect(fetcher.mock.calls[4][1]?.signal).not.toBe(readSignal);
  fetcher.mockResolvedValueOnce(new Response("unavailable", { status: 503 }));
  await expect(fetchFactoryData()).rejects.toThrow("Directory unavailable (503)");
  expect(factoryDirectoryState().status).toBe("unavailable");
});
