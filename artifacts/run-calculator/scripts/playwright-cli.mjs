import { accessSync, constants } from "node:fs";
import path from "node:path";

export function playwrightCliInvocation(calculatorRoot, args) {
  const cli = path.resolve(calculatorRoot, "node_modules/@playwright/test/cli.js");
  try {
    accessSync(cli, constants.R_OK);
    return { command: process.execPath, args: [cli, ...args] };
  } catch {
    // Lightweight unit fixtures use an executable shim instead of installing
    // the Playwright package. Keep that test seam while real runs use Node
    // directly, which works on Windows without shelling through .cmd files.
    return {
      command: path.resolve(calculatorRoot, "node_modules/.bin/playwright"),
      args,
    };
  }
}
