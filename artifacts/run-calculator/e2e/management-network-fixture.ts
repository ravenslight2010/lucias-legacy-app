import { test as base } from "@playwright/test";
import { createSlowNetworkProxy } from "./slow-network-proxy.mjs";

export type SlowNetworkProxy = Awaited<ReturnType<typeof createSlowNetworkProxy>>;

export const test = base.extend<{ slowNetworkProxy: SlowNetworkProxy | null }>({
  slowNetworkProxy: async ({ browserName }, use, testInfo) => {
    if (browserName !== "webkit" || !testInfo.title.includes("@mobile-slow-network")) {
      await use(null);
      return;
    }
    const proxy = await createSlowNetworkProxy([
      testInfo.project.use.baseURL!,
      process.env.PLAYWRIGHT_API_BASE_URL ?? "http://127.0.0.1:18083",
    ]);
    try {
      await use(proxy);
    } finally {
      await proxy.close();
    }
  },
  proxy: async ({ proxy, slowNetworkProxy }, use) => {
    await use(slowNetworkProxy
      ? { server: slowNetworkProxy.server, bypass: "fonts.googleapis.com,fonts.gstatic.com" }
      : proxy);
  },
});
