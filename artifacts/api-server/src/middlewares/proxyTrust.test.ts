import express from "express";
import { describe, expect, it } from "vitest";
import { configureTrustedProxy } from "./proxyTrust";

describe("production proxy trust configuration", () => {
  it("trusts only loopback when explicitly enabled for the local HTTPS proxy", () => {
    const app = express();
    configureTrustedProxy(app, "loopback");

    const trust = app.get("trust proxy fn") as (address: string, hop: number) => boolean;
    expect(trust("127.0.0.1", 0)).toBe(true);
    expect(trust("::1", 0)).toBe(true);
    expect(trust("::ffff:127.0.0.1", 0)).toBe(true);
    expect(trust("192.168.1.50", 0)).toBe(false);
    expect(trust("10.0.0.2", 0)).toBe(false);
  });

  it("rejects broad or unknown proxy trust modes", () => {
    expect(() => configureTrustedProxy(express(), "true")).toThrow(/loopback/);
    expect(() => configureTrustedProxy(express(), "192.168.0.0/16")).toThrow(/loopback/);
  });
});
