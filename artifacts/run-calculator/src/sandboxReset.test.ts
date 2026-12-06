import { describe, expect, it, vi } from "vitest";
import { resetSandboxAndReload } from "./sandboxReset";

describe("sandbox reset feedback", () => {
  it("does not reload after a rejected reset and reports the failure", async () => {
    const reload = vi.fn();
    const onError = vi.fn();
    const error = new Error("Reset was rejected.");
    await expect(resetSandboxAndReload(async () => { throw error; }, reload, onError)).resolves.toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(error);
  });

  it("reloads only after the reset request succeeds", async () => {
    const reload = vi.fn();
    const onError = vi.fn();
    await expect(resetSandboxAndReload(async () => ({ ok: true }), reload, onError)).resolves.toBe(true);
    expect(reload).toHaveBeenCalledOnce();
    expect(onError).not.toHaveBeenCalled();
  });
});
