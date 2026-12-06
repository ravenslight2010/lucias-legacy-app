import { describe, expect, it } from "vitest";
import { getRoleBadgeLabel } from "./roleLabels";

describe("role badge labels", () => {
  it("shows the account role rather than the manager's supervisor-mode status", () => {
    expect(getRoleBadgeLabel(true, true)).toBe("Manager");
    expect(getRoleBadgeLabel(false, true)).toBe("Supervisor");
    expect(getRoleBadgeLabel(false, false)).toBe("Operator");
  });
});
