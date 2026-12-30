import type { BrowserContext, Page } from "@playwright/test";

export type ManualFetchGateResult = {
  request: {
    path: string;
    method: string;
    id: string;
    runId: string;
    section: string;
  };
  response?: {
    status: number;
    ok: boolean;
    path: string;
    json?: unknown;
    jsonReadError?: string;
  };
  transportError?: {
    name: string;
    message: string;
  };
};

/** Delay the real transport, including requests owned by an application worker. */
export async function installManualFetchGate(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as Window & { __continuationManualGate?: any };
    if (target.__continuationManualGate) throw new Error("Manual fetch gate already installed");
    const original = window.fetch.bind(window);
    let release!: () => void;
    const released = new Promise<void>((resolve) => { release = resolve; });
    const gate: any = {
      original,
      release,
      released,
      request: undefined,
      result: undefined,
      phase: "installed",
    };
    target.__continuationManualGate = gate;
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const inputRequest = input instanceof Request ? input : undefined;
      const url = new URL(inputRequest?.url ?? String(input), window.location.href);
      const method = init?.method ?? inputRequest?.method ?? "GET";
      if (!gate.request && url.pathname === "/api/sync/manual-section" && method === "POST") {
        // Inspect a clone without consuming Request inputs or changing the
        // argument shape seen by the application's installed fetch wrappers.
        const request = new Request(input instanceof Request ? input.clone() : input, init);
        const body = JSON.parse(await request.clone().text());
        gate.phase = "captured";
        gate.request = {
          path: url.pathname,
          method: request.method,
          body,
        };
        gate.phase = "awaiting-release";
        await released;
        gate.phase = "original-started";
        const identity = {
          path: url.pathname,
          method: request.method,
          id: String(body?.id ?? ""),
          runId: String(body?.runId ?? ""),
          section: String(body?.section ?? ""),
        };
        try {
          const response = await original(input, init);
          gate.phase = "original-settled";
          // Record transport metadata before handing the real response back.
          // Playwright reads the delivered response body in Node, avoiding a
          // second page-side stream consumer that can stall WebKit.
          gate.result = {
            request: identity,
            response: {
              status: response.status,
              ok: response.ok,
              path: response.url ? new URL(response.url).pathname : url.pathname,
            },
          };
          return response;
        } catch (error) {
          gate.phase = "original-rejected";
          gate.result = {
            request: identity,
            transportError: {
              name: error instanceof Error ? error.name : "UnknownTransportError",
              message: "The original fetch rejected before a Response was available.",
            },
          };
          throw error;
        }
      }
      return original(input, init);
    }) as typeof window.fetch;
  });
}

export async function capturedManualRequest(page: Page): Promise<{
  path: string;
  method: string;
  body: {
    id: string;
    runId: string;
    section: string;
    values: Record<string, number>;
    baseValues: Record<string, number>;
  };
}> {
  await page.waitForFunction(
    () => Boolean((window as Window & { __continuationManualGate?: any }).__continuationManualGate?.request),
    undefined,
    { timeout: 10_000 },
  );
  return await page.evaluate(() => {
    const request = (window as Window & { __continuationManualGate?: any })
      .__continuationManualGate?.request;
    if (!request) throw new Error("Manual fetch gate did not capture a request");
    return request;
  });
}

export async function releaseManualFetchGate(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as Window & { __continuationManualGate?: any };
    const gate = target.__continuationManualGate;
    if (!gate) return;
    window.fetch = gate.original;
    gate.release();
  });
}

/** Release and inspect the genuine fetch result without depending on Playwright's
 * response-to-request body association (which can differ through a service worker).
 */
export async function releaseAndCaptureManualFetchGate(page: Page): Promise<ManualFetchGateResult> {
  const captured = await capturedManualRequest(page);
  const responsePromise = page.waitForResponse((response) => {
    const request = response.request();
    if (
      new URL(response.url()).pathname !== "/api/sync/manual-section"
      || request.method() !== "POST"
    ) return false;
    try {
      const body = request.postDataJSON() as { id?: unknown } | null;
      return String(body?.id ?? "") === captured.body.id;
    } catch {
      return false;
    }
  }, { timeout: 20_000 }).then(
    (response) => ({ response }),
    (error: unknown) => ({ error }),
  );
  await releaseManualFetchGate(page);
  const observed = await responsePromise;
  if (!("response" in observed)) {
    const transportResult = await page.evaluate(() =>
      (window as Window & { __continuationManualGate?: any })
        .__continuationManualGate?.result as ManualFetchGateResult | undefined,
    ).catch(() => undefined);
    if (!page.isClosed()) {
      await page.evaluate(() => {
        delete (window as Window & { __continuationManualGate?: any }).__continuationManualGate;
      });
    }
    if (transportResult?.transportError) return transportResult;
    if (transportResult?.response) {
      throw new Error(
        "The page fetch completed, but Playwright did not observe the matching manual-section response.",
        { cause: observed.error },
      );
    }
    throw observed.error;
  }
  const response = observed.response;
  // Playwright can observe the network response before WebKit settles the
  // page's own fetch promise. Let the application receive that Response before
  // Node reads the body; otherwise the test can assert while the correction is
  // still pending even though the server has already returned a terminal 409.
  try {
    await page.waitForFunction(() => {
      const result = (window as Window & { __continuationManualGate?: any })
        .__continuationManualGate?.result as ManualFetchGateResult | undefined;
      return Boolean(result?.response || result?.transportError);
    }, undefined, { timeout: 10_000 });
  } catch (error) {
    const observedPhase = await page.evaluate(() => {
      const phase = (window as Window & { __continuationManualGate?: any })
        .__continuationManualGate?.phase;
      return typeof phase === "string" ? phase : "not-set";
    }).catch(() => "unavailable");
    const knownPhases = new Set([
      "installed",
      "captured",
      "awaiting-release",
      "original-started",
      "original-settled",
      "original-rejected",
    ]);
    const phase = knownPhases.has(observedPhase) ? observedPhase : "unknown";
    throw new Error(
      `The page-side manual fetch gate did not publish a result (phase: ${phase}).`,
      { cause: error },
    );
  }
  let json: unknown;
  let jsonReadError: string | undefined;
  try {
    json = await response.json();
  } catch (error) {
    jsonReadError = error instanceof Error ? error.name : "ResponseBodyParseError";
  }
  const result: ManualFetchGateResult = {
    request: {
      path: captured.path,
      method: captured.method,
      id: captured.body.id,
      runId: captured.body.runId,
      section: captured.body.section,
    },
    response: {
      status: response.status(),
      ok: response.ok(),
      path: new URL(response.url()).pathname,
      json,
      ...(jsonReadError ? { jsonReadError } : {}),
    },
  };
  await page.evaluate(() => {
    delete (window as Window & { __continuationManualGate?: any }).__continuationManualGate;
  });
  return result;
}

export async function reconnectAtSessionBoundary(
  fixture: { context: BrowserContext; page: Page },
): Promise<void> {
  await fixture.context.setOffline(false);
  // Reconnect can already have revalidated the session. Otherwise activate the
  // visible retry control atomically, without injecting an identity or reloading.
  await fixture.page.evaluate(() => {
    const retry = document.querySelector<HTMLButtonElement>('[data-testid="auth-startup-retry"]');
    if (retry && retry.getClientRects().length > 0 && !retry.disabled) retry.click();
  });
  await fixture.page.getByTestId("tab-run").waitFor({ state: "visible", timeout: 20_000 });
}
