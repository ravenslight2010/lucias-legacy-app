import type { PlaywrightTestConfig } from "@playwright/test";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const calculatorRoot = fileURLToPath(new URL(".", import.meta.url));
const apiRoot = resolve(calculatorRoot, "../api-server");
const releaseApiPort = process.env.RELEASE_BROWSER_API_PORT ?? "18083";
const releaseWebPort = process.env.RELEASE_BROWSER_WEB_PORT ?? "18084";
const RELEASE_BROWSER_API_URL = `http://127.0.0.1:${releaseApiPort}`;
export const RELEASE_BROWSER_BASE_URL = `http://127.0.0.1:${releaseWebPort}`;

export function releaseBrowserBaseUrl(fallback: string): string {
  return process.env.RELEASE_BROWSER_LOCAL_SERVERS === "1"
    ? RELEASE_BROWSER_BASE_URL
    : fallback;
}

export function releaseBrowserWebServers(mode: "preview" | "source" = "preview"):
  | PlaywrightTestConfig["webServer"]
  | undefined {
  if (process.env.RELEASE_BROWSER_LOCAL_SERVERS !== "1") return undefined;
  const webCommand = mode === "source"
    ? `pnpm exec vite --config vite.config.ts --host 0.0.0.0 --port ${releaseWebPort}`
    : `pnpm run build && pnpm exec vite preview --config vite.config.ts --host 0.0.0.0 --port ${releaseWebPort}`;
  return [
    {
      command: "pnpm run build && node --enable-source-maps ./dist/index.mjs",
      cwd: apiRoot,
      env: {
        npm_config_manage_package_manager_versions: "false",
        NODE_ENV: "development",
        PORT: releaseApiPort,
        DATABASE_POOL_MAX: "24",
        DISABLE_BACKGROUND_AUXILIARY_SCHEDULERS: "1",
      },
      url: `${RELEASE_BROWSER_API_URL}/api/readyz`,
      reuseExistingServer: false,
      timeout: 300_000,
    },
    {
      command: webCommand,
      cwd: calculatorRoot,
      env: {
        npm_config_manage_package_manager_versions: "false",
        VITE_API_PROXY_TARGET: RELEASE_BROWSER_API_URL,
        ...(mode === "preview"
          ? { NODE_ENV: "production", BUILD_IDENTITY_MODE: "development" }
          : {}),
      },
      url: RELEASE_BROWSER_BASE_URL,
      reuseExistingServer: false,
      timeout: 300_000,
    },
  ];
}