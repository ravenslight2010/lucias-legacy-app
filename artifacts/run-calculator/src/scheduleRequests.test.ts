import { describe, expect, it, vi } from "vitest";
import { deleteScheduledDayAfterConfirmation, fetchScheduledDays } from "./scheduleRequests";

function response(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("scheduled-day requests", () => {
  it("returns a confirmed empty schedule separately from request failures", async () => {
    await expect(fetchScheduledDays(async () => response([]), "2030-01-01")).resolves.toEqual([]);
    await expect(fetchScheduledDays(async () => response({ error: "Unauthorized" }, 401), "2030-01-01"))
      .rejects.toThrow("Unauthorized");
    await expect(fetchScheduledDays(async () => { throw new Error("offline"); }, "2030-01-01"))
      .rejects.toThrow("offline");
  });

  it("does not remove a schedule locally when the server rejects deletion", async () => {
    const onDeleted = vi.fn();
    await expect(
      deleteScheduledDayAfterConfirmation(
        "2030-01-02",
        "2030-01-01",
        async () => response({ error: "Today or past schedules cannot be deleted." }, 409),
        onDeleted,
      ),
    ).rejects.toThrow("Today or past schedules cannot be deleted.");
    expect(onDeleted).not.toHaveBeenCalled();
  });

  it("removes a schedule locally only after the server confirms deletion", async () => {
    const onDeleted = vi.fn();
    await expect(
      deleteScheduledDayAfterConfirmation(
        "2030-01-02",
        "2030-01-01",
        async () => response({ ok: true }),
        onDeleted,
      ),
    ).resolves.toBeUndefined();
    expect(onDeleted).toHaveBeenCalledOnce();
  });
});
