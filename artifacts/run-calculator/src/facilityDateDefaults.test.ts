import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { stableAlertId } from "./alertIds";
import { fetchScheduledDays } from "./scheduleRequests";
import { localDateStr, todayStr } from "./utils";

// 9 PM on Jan 1 in Chicago is already Jan 2 in UTC.
describe("default dates in the evening", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-01-02T03:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("uses the local calendar day", () => {
    expect(todayStr()).toBe("2027-01-01");
    expect(localDateStr(new Date("2026-12-02T03:00:00.000Z"))).toBe("2026-12-01");
  });

  it("asks for the schedule from today, not tomorrow", async () => {
    const fetcher = vi.fn(async () => new Response("[]", { status: 200 }));
    await fetchScheduledDays(fetcher as unknown as typeof fetch);
    expect(fetcher.mock.calls[0]?.[0 as never]).toContain("today=2027-01-01");
  });

  it("stamps alert IDs with the local day", async () => {
    expect(await stableAlertId("run-1", 1, "run-complete")).toMatch(/^2027-01-01:/);
  });
});
