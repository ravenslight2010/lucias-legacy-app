// @vitest-environment node
import { expect, it } from "vitest";
import { keepaliveForSyncWrite } from "./syncWriteTransport";

it("lets a small autosave already in flight survive document exit", () => {
  expect(keepaliveForSyncWrite("{}")).toBe(true);
});

it("keeps over-quota snapshots on normal transport using UTF-8 byte length", () => {
  expect(keepaliveForSyncWrite("a".repeat(64 * 1024))).toBe(true);
  expect(keepaliveForSyncWrite("a".repeat(64 * 1024 + 1))).toBe(false);
  expect(keepaliveForSyncWrite("🍕".repeat(16 * 1024))).toBe(true);
  expect(keepaliveForSyncWrite("🍕".repeat(16 * 1024 + 1))).toBe(false);
});
