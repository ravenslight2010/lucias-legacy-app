import { describe, expect, it } from "vitest";
import {
  syncHeartbeatInterval, syncHeartbeatFrame, parseSyncHeartbeat, SYNC_HEARTBEAT_EVENT,
} from "./streamHeartbeat";

describe("transport heartbeat contract", () => {
  it("bounds server configuration while preserving the normal cadence", () => {
    expect(syncHeartbeatInterval(undefined)).toBe(15_000);
    expect(syncHeartbeatInterval("invalid")).toBe(15_000);
    expect(syncHeartbeatInterval(Infinity)).toBe(15_000);
    expect(syncHeartbeatInterval(-1)).toBe(15_000);
    expect(syncHeartbeatInterval("100")).toBe(1_000);
    expect(syncHeartbeatInterval("60000")).toBe(60_000);
    expect(syncHeartbeatInterval(900_000)).toBe(120_000);
  });

  it("emits a named event with no state, identities, acknowledgement, or payload", () => {
    expect(syncHeartbeatFrame(15_000)).toBe(
      `event: ${SYNC_HEARTBEAT_EVENT}\ndata: {"intervalMs":15000}\n\n`,
    );
    expect(parseSyncHeartbeat('{"intervalMs":15000}')).toBe(15_000);
  });

  it.each([
    null, 15_000, "", "not json", "null", "[]", "15000",
    '{"intervalMs":"15000"}', '{"intervalMs":0}', '{"intervalMs":999}',
    '{"intervalMs":120001}', '{"intervalMs":15000.5}',
    '{"intervalMs":15000,"initial":true}', " ".repeat(129),
  ])("ignores malformed or out-of-range pulse %j", (input) => {
    expect(parseSyncHeartbeat(input)).toBeNull();
  });
});
