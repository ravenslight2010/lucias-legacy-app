import type { Express } from "express";

export function configureTrustedProxy(
  app: Express,
  mode: string | undefined,
): void {
  if (!mode) return;
  if (mode !== "loopback") {
    throw new Error('TRUST_PROXY supports only the explicit value "loopback".');
  }
  app.set("trust proxy", "loopback");
}
