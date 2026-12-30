import { describe, expect, it } from "vitest";
import {
  CONFIGURATION_INVALIDATION_FAMILIES,
  configurationInvalidationPayload,
  scheduledDaysInvalidationPayload,
  shouldReceiveConfigurationInvalidation,
  shouldReceiveScheduledDaysInvalidation,
} from "./sync";

describe("configuration invalidation contract", () => {
  it("is a bounded reload nudge with legacy master-data fields", () => {
    const payload = configurationInvalidationPayload("client-a", "supervisor-pin");

    expect(payload).toEqual({
      type: "master-data",
      masterDataChanged: true,
      configurationInvalidated: true,
      family: "supervisor-pin",
      senderId: "client-a",
    });
    expect(JSON.stringify(payload)).not.toContain("1234");
    expect(Object.keys(payload).sort()).toEqual([
      "configurationInvalidated",
      "family",
      "masterDataChanged",
      "senderId",
      "type",
    ]);
  });

  it("only permits the allowlisted configuration families", () => {
    expect(CONFIGURATION_INVALIDATION_FAMILIES).toEqual([
      "master-data",
      "profiles",
      "factory-data",
      "die-types",
      "supervisor-pin",
      "name-links",
      "merged-away",
    ]);
    expect(configurationInvalidationPayload("client-a", "request-body")).toMatchObject({
      family: "master-data",
    });
  });

  it("is scope-bound, excludes the sender, and is not date-bound", () => {
    const otherDayClient = { clientId: "client-b", scope: "live" as const, watchDate: "2040-01-02" };
    expect(shouldReceiveConfigurationInvalidation(otherDayClient, "client-a", "live")).toBe(true);
    expect(shouldReceiveConfigurationInvalidation(
      { ...otherDayClient, clientId: "client-a" }, "client-a", "live",
    )).toBe(false);
    expect(shouldReceiveConfigurationInvalidation(
      { ...otherDayClient, scope: "sandbox" }, "client-a", "live",
    )).toBe(false);
  });

  it("notifies other devices when a future schedule day changes", () => {
    const client = { clientId: "client-b", scope: "live" as const, watchDate: "2040-01-02" };
    expect(scheduledDaysInvalidationPayload("client-a", "2040-01-03", 8)).toEqual({
      scheduledDaysChanged: true,
      scheduledDate: "2040-01-03",
      scheduledRevision: 8,
      senderId: "client-a",
    });
    expect(shouldReceiveScheduledDaysInvalidation(client, "client-a", "live", "2040-01-03")).toBe(true);
    expect(shouldReceiveScheduledDaysInvalidation(client, "client-b", "live", "2040-01-03")).toBe(false);
    expect(shouldReceiveScheduledDaysInvalidation(client, "client-a", "sandbox", "2040-01-03")).toBe(false);
    expect(shouldReceiveScheduledDaysInvalidation(client, "client-a", "live", "2040-01-02")).toBe(false);
    expect(shouldReceiveScheduledDaysInvalidation(client, "client-a", "live", "2040-01-01")).toBe(false);
  });
});