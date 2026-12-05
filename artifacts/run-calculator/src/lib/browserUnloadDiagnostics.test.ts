// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Page } from "@playwright/test";
import { observeWebKitUnloadTelemetry } from "../../e2e/webkit-unload-diagnostics";

vi.mock("../../e2e/isolation", () => ({ uniqueTestId: () => "fixture-unload" }));

const diagnostic = {
  name: "Fetch API cannot load http",
  message: "/127.0.0.1:18084/api/incidents due to access control checks.",
} as Error;

describe("WebKit unload observation", () => {
  const fixture = () => {
    const on = vi.fn();
    const addInitScript = vi.fn().mockResolvedValue(undefined);
    const evaluate = vi.fn().mockResolvedValue(undefined);
    const page = { on, addInitScript, evaluate } as unknown as Page;
    return { page, on, addInitScript, evaluate };
  };

  it("installs on the current document and every subsequent document", async () => {
    const peer = fixture();
    await observeWebKitUnloadTelemetry(peer.page, "webkit", new Set());
    expect(peer.addInitScript).toHaveBeenCalledOnce();
    expect(peer.evaluate).toHaveBeenCalledWith(...peer.addInitScript.mock.calls[0]);
  });

  it("requires the observed marker before consuming a successful-origin diagnostic", async () => {
    const peer = fixture();
    const consume = await observeWebKitUnloadTelemetry(peer.page, "webkit", new Set(["http://127.0.0.1:18084"]));
    expect(consume(diagnostic)).toBeNull();
    const listener = peer.on.mock.calls.find(([event]) => event === "console")![1];
    listener({ type: () => "debug", text: () => "unrelated http://127.0.0.1:18084" });
    expect(consume(diagnostic)).toBeNull();
    listener({ type: () => "debug", text: () => "fixture-unload http://127.0.0.1:18084" });
    expect(consume(diagnostic)).toBe("/api/incidents");
    expect(consume(diagnostic)).toBeNull();
    listener({ type: () => "debug", text: () => "fixture-unload:phase pagehide" });
    expect(consume(diagnostic)).toBeNull();
  });

  it("never changes another browser engine's error handling", async () => {
    const peer = fixture();
    const consume = await observeWebKitUnloadTelemetry(peer.page, "chromium", new Set());
    expect(consume(diagnostic)).toBeNull();
    expect(peer.on).not.toHaveBeenCalled();
    expect(peer.addInitScript).not.toHaveBeenCalled();
    expect(peer.evaluate).not.toHaveBeenCalled();
  });

  it("reports real boundaries, not trace-only phase messages, to an optional observer", async () => {
    const peer = fixture();
    const onBoundary = vi.fn();
    await observeWebKitUnloadTelemetry(peer.page, "webkit", new Set(), onBoundary);
    const listener = peer.on.mock.calls.find(([event]) => event === "console")![1];
    listener({ type: () => "debug", text: () => "fixture-unload:phase beforeunload" });
    expect(onBoundary).not.toHaveBeenCalled();
    listener({ type: () => "debug", text: () => "fixture-unload http://127.0.0.1:18084" });
    expect(onBoundary).toHaveBeenCalledExactlyOnceWith({
      at: expect.any(Number), origin: "http://127.0.0.1:18084",
    });
  });
});
