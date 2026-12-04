import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Share the availability decision between the runner and its test surfaces:
// omitting an optional server must also omit visits to that server.
export function reducedMotionHarness({
  calculatorDir = path.resolve(fileURLToPath(new URL("../", import.meta.url))),
  calculatorPort = 4185,
  mockupPort = 4186,
  serveBuiltOutput = false,
  exists = existsSync,
} = {}) {
  const mockupDir = path.resolve(calculatorDir, "../mockup-sandbox");
  const calculatorUrl = `http://127.0.0.1:${calculatorPort}`;
  const mockupUrl = `http://127.0.0.1:${mockupPort}`;
  const hasSandbox = exists(path.join(mockupDir, "vite.config.ts"));
  const server = (cwd, port, url, devCommand) => ({
    command: serveBuiltOutput
      ? "pnpm exec vite preview --config vite.config.ts --host 127.0.0.1"
      : `pnpm exec vite ${devCommand}--config vite.config.ts --host 127.0.0.1`,
    cwd,
    url,
    env: { PORT: String(port), BASE_PATH: "/" },
    reuseExistingServer: false,
    timeout: 120_000,
  });
  return {
    hasSandbox,
    webServer: [
      server(calculatorDir, calculatorPort, calculatorUrl, ""),
      ...(hasSandbox ? [server(mockupDir, mockupPort, mockupUrl, "dev ")] : []),
    ],
    surfaces: [
      { name: "calculator", url: calculatorUrl, preview: false },
      ...(hasSandbox ? [
        {
          name: "packing preview — current",
          url: `${mockupUrl}/preview/screen-improvements/PackTabCurrent`,
          preview: true,
        },
        {
          name: "packing preview — improved",
          url: `${mockupUrl}/preview/screen-improvements/PackTabImproved`,
          preview: true,
        },
      ] : []),
    ],
  };
}
