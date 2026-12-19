import { expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test, type SlowNetworkProxy } from "./management-network-fixture";

const MANIFEST_PATH = fileURLToPath(
  new URL("../dist/public/.vite/workbook-boundary-manifest.json", import.meta.url),
);
const manifest = JSON.parse(readFileSync(MANIFEST_PATH, "utf8")) as {
  chunks: Record<string, { modules?: string[] }>;
};
const authPageFile = Object.entries(manifest.chunks).find(([, chunk]) =>
  chunk.modules?.some((module) => /\/src\/pages\/auth\.[cm]?[jt]sx?$/.test(module.replaceAll("\\", "/"))),
)?.[0];

if (!authPageFile) {
  throw new Error("The production build is missing the authentication page chunk.");
}

type StartupSample = {
  sample: number;
  pageLoadMs: number;
  landingVisibleMs: number;
  javascriptTransferBytes: number;
  javascriptResourceCount: number;
};

function median(values: number[]): number {
  const ordered = [...values].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  return ordered.length % 2 === 0
    ? (ordered[middle - 1]! + ordered[middle]!) / 2
    : ordered[middle]!;
}

async function configureColdSlowPhone(
  page: Page,
  slowNetworkProxy: SlowNetworkProxy | null,
): Promise<void> {
  // WebKit uses the same 400 ms / 500 Kbps profile through the streaming
  // loopback proxy; CDP network emulation is Chromium-only.
  if (slowNetworkProxy) return;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 400,
    downloadThroughput: Math.round((500 * 1024) / 8),
    uploadThroughput: Math.round((500 * 1024) / 8),
    connectionType: "cellular3g",
  });
}

test("measures cold signed-out startup and loads sign-in only after intent @mobile-slow-network", async ({
  browser,
  browserName,
  slowNetworkProxy,
}) => {
  if (browserName === "webkit" && !slowNetworkProxy) {
    throw new Error("The WebKit signed-out startup test requires its isolated slow-network proxy.");
  }
  if (slowNetworkProxy) slowNetworkProxy.enable();
  const samples: StartupSample[] = [];
  const samplePages: Page[] = [];

  for (let sample = 1; sample <= 5; sample += 1) {
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      serviceWorkers: "block",
      ...(slowNetworkProxy
        ? {
            proxy: {
              server: slowNetworkProxy.server,
              bypass: "fonts.googleapis.com,fonts.gstatic.com",
            },
          }
        : {}),
    });
    const page = await context.newPage();
    const requestedPaths: string[] = [];
    const pageErrors: string[] = [];
    await configureColdSlowPhone(page, slowNetworkProxy);
    await page.route("**/api/me", (route) =>
      route.fulfill({
        status: 401,
        contentType: "application/json",
        body: JSON.stringify({ error: "Not authenticated" }),
      }),
    );
    await page.route("**/api/incidents", (route) => route.fulfill({ status: 204 }));
    await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
    await page.route("https://fonts.gstatic.com/**", (route) => route.abort());
    page.on("request", (request) => requestedPaths.push(new URL(request.url()).pathname));
    page.on("pageerror", (error) => pageErrors.push(error.message));
    await page.addInitScript(() => {
      const markLanding = () => {
        if (
          document.querySelector("h1")?.textContent?.includes("Production Run Calculator") &&
          performance.getEntriesByName("signed-out-landing-visible").length === 0
        ) {
          performance.mark("signed-out-landing-visible");
        }
      };
      const observer = new MutationObserver(markLanding);
      observer.observe(document, { attributes: true, childList: true, subtree: true });
      document.addEventListener("DOMContentLoaded", markLanding, { once: true });
    });

    await page.goto("/", { waitUntil: "load", timeout: 60_000 });
    await expect(
      page.getByRole("heading", { name: "Production Run Calculator", exact: true }),
    ).toBeVisible();
    const sampleResult = await page.evaluate(() => {
      const navigation = performance.getEntriesByType("navigation").at(-1) as
        | PerformanceNavigationTiming
        | undefined;
      const landing = performance.getEntriesByName("signed-out-landing-visible").at(-1) as
        | PerformanceMark
        | undefined;
      if (!navigation || !landing) {
        throw new Error("Signed-out page-load and landing-visibility marks must be recorded.");
      }
      const scripts = performance.getEntriesByType("resource").filter(
        (entry): entry is PerformanceResourceTiming =>
          entry instanceof PerformanceResourceTiming &&
          new URL(entry.name).origin === location.origin &&
          /\.(?:m?js)$/.test(new URL(entry.name).pathname),
      );
      return {
        pageLoadMs: Math.round(navigation.loadEventEnd - navigation.startTime),
        landingVisibleMs: Math.round(landing.startTime - navigation.startTime),
        javascriptTransferBytes: scripts.reduce((total, entry) => total + entry.transferSize, 0),
        javascriptResourceCount: scripts.length,
      };
    });
    expect(sampleResult.pageLoadMs).toBeGreaterThan(0);
    expect(sampleResult.landingVisibleMs).toBeGreaterThan(0);
    expect(
      requestedPaths.filter((path) => path.endsWith(authPageFile!)),
      "the account forms must not be requested before sign-in is chosen",
    ).toEqual([]);
    expect(pageErrors).toEqual([]);
    samples.push({ sample, ...sampleResult });
    samplePages.push(page);

    if (sample < 5) await context.close();
  }

  const lastPage = samplePages.at(-1)!;
  await lastPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(
    lastPage.getByRole("heading", { name: "Sign in to Run Calculator", exact: true }),
  ).toBeVisible({ timeout: 20_000 });
  await expect.poll(() =>
    lastPage.evaluate((file) =>
      performance.getEntriesByType("resource")
        .filter((entry) => new URL(entry.name).pathname.endsWith(file))
        .length,
    authPageFile),
  ).toBeGreaterThan(0);
  expect(samples).toHaveLength(5);

  console.log("SIGNED_OUT_STARTUP_MEASUREMENT", JSON.stringify({
    profile: `390×844 ${browserName === "chromium" ? "Chromium" : "Playwright WebKit"}, fresh cache, 400 ms latency, 500 Kbps, service worker blocked`,
    networkTransport: slowNetworkProxy ? "streaming HTTP test proxy" : "Chromium CDP",
    samples,
    summary: {
      sampleCount: samples.length,
      pageLoadMedianMs: median(samples.map(({ pageLoadMs }) => pageLoadMs)),
      landingVisibleMedianMs: median(samples.map(({ landingVisibleMs }) => landingVisibleMs)),
      landingVisibleRangeMs: [
        Math.min(...samples.map(({ landingVisibleMs }) => landingVisibleMs)),
        Math.max(...samples.map(({ landingVisibleMs }) => landingVisibleMs)),
      ],
      javascriptTransferBytes: samples.map(({ javascriptTransferBytes }) => javascriptTransferBytes),
    },
  }));
  for (const page of samplePages) await page.context().close();
});
