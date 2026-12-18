// @vitest-environment node
import { createContext, runInContext } from "node:vm";
import type { Page } from "@playwright/test";
import { expect, it, vi } from "vitest";
import {
  installManualFetchGate,
  releaseAndCaptureManualFetchGate,
} from "../../e2e/operationalRecoveryFixtures";

it("captures the matching response body without cloning a page-side stream", async () => {
  const body = { code: "section_changed", outcome: "conflict" };
  const response = new Response(JSON.stringify(body), { status: 409 });
  const clone = vi.spyOn(response, "clone");
  vi.spyOn(response, "json").mockImplementation(async () => {
    return body;
  });
  const observedResponse = {
    request: () => ({
      method: () => "POST",
      postDataJSON: () => ({ id: "held" }),
    }),
    url: () => "https://fixture.test/api/sync/manual-section",
    status: () => 409,
    ok: () => false,
    json: vi.fn(async () => body),
  };
  let responsePredicate: ((candidate: typeof observedResponse) => boolean) | undefined;
  let resolveObservedResponse!: (candidate: typeof observedResponse) => void;
  const original = vi.fn().mockImplementation(async () => {
    expect(responsePredicate?.(observedResponse)).toBe(true);
    resolveObservedResponse(observedResponse);
    return response;
  });
  const window = {
    fetch: original, location: { href: "https://fixture.test/" },
    __continuationManualGate: undefined as undefined | { request?: unknown },
  };
  const context = createContext({ window, Request, URL, Error });
  const page = {
    evaluate: async (fn: () => unknown) => runInContext(`(${fn.toString()})()`, context),
    waitForFunction: async (fn: () => unknown) => {
      await vi.waitFor(() => expect(runInContext(`(${fn.toString()})()`, context)).toBeTruthy(), {
        timeout: 1_000,
        interval: 5,
      });
    },
    waitForResponse: vi.fn((predicate: (candidate: typeof observedResponse) => boolean) => {
      responsePredicate = predicate;
      return new Promise<typeof observedResponse>((resolve) => {
        resolveObservedResponse = resolve;
      });
    }),
  } as unknown as Page;
  await installManualFetchGate(page);
  const input = "https://fixture.test/api/sync/manual-section";
  const init = {
    method: "POST",
    body: JSON.stringify({ id: "held", runId: "run-a", section: "packaging" }),
  };
  const request = window.fetch(input, init);
  const resultPromise = releaseAndCaptureManualFetchGate(page);
  expect(original).not.toHaveBeenCalled();
  const result = await resultPromise;
  expect(original).toHaveBeenCalledExactlyOnceWith(input, init);
  expect(await (await request).json()).toEqual(body);
  expect(clone).not.toHaveBeenCalled();
  expect(result).toMatchObject({
    request: { id: "held", runId: "run-a", section: "packaging", method: "POST" },
    response: { status: 409, json: body },
  });
});
