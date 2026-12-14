// @vitest-environment node
import { createContext, runInContext } from "node:vm";
import type { Page } from "@playwright/test";
import { expect, it, vi } from "vitest";
import { installManualFetchGate, releaseManualFetchGate } from "../../e2e/operationalRecoveryFixtures";

it("hands the original response to the app before awaiting the diagnostic clone's body", async () => {
  const body = { code: "section_changed", outcome: "conflict" };
  let consumed!: (value: typeof body) => void;
  const appConsumed = new Promise<typeof body>((resolve) => { consumed = resolve; });
  const response = new Response(JSON.stringify(body), { status: 409 });
  vi.spyOn(response, "clone").mockReturnValue({
    // Model a tee whose diagnostic branch cannot finish until the app reads
    // the original. The observer must not deadlock that read.
    json: () => appConsumed,
  } as Response);
  vi.spyOn(response, "json").mockImplementation(async () => {
    consumed(body);
    return body;
  });
  const original = vi.fn().mockResolvedValue(response);
  const window = {
    fetch: original, location: { href: "https://fixture.test/" },
    __continuationManualGate: undefined as undefined | {
      request?: unknown; result?: { response: { status: number; json: unknown } };
    },
  };
  const context = createContext({ window, Request, URL, Error });
  const page = {
    evaluate: async (fn: () => unknown) => runInContext(`(${fn.toString()})()`, context),
  } as unknown as Page;
  await installManualFetchGate(page);
  const input = "https://fixture.test/api/sync/manual-section";
  const init = {
    method: "POST",
    body: JSON.stringify({ id: "held", runId: "run-a", section: "packaging" }),
  };
  let returned: Response | undefined;
  const request = window.fetch(input, init).then((value: Response) => { returned = value; return value; });
  try {
    await vi.waitFor(() => expect(window.__continuationManualGate?.request).toBeDefined());
    expect(original).not.toHaveBeenCalled();
    await releaseManualFetchGate(page);
    await vi.waitFor(() => expect(returned).toBe(response), { timeout: 150, interval: 5 });
    expect(original).toHaveBeenCalledExactlyOnceWith(input, init);
    expect(await (await request).json()).toEqual(body);
    await vi.waitFor(() => expect(window.__continuationManualGate?.result).toMatchObject({
      request: { id: "held", runId: "run-a", section: "packaging", method: "POST" },
      response: { status: 409, json: body },
    }));
  } finally {
    consumed(body);
    await request;
  }
});
