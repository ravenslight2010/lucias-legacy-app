import { describe, expect, it } from "vitest";
import { facilityDayEnd, facilityDayStart } from "./facilityTime";

describe("facility day boundaries", () => {
  const zone = "America/Chicago";

  it("keeps evening activity on the day it happened", () => {
    const ninePm = new Date("2027-01-02T03:00:00.000Z");
    expect(ninePm >= facilityDayStart("2027-01-01", zone)).toBe(true);
    expect(ninePm <= facilityDayEnd("2027-01-01", zone)).toBe(true);
    expect(ninePm >= facilityDayStart("2027-01-02", zone)).toBe(false);
  });

  it("uses the standard and daylight offsets", () => {
    expect(facilityDayStart("2027-01-01", zone).toISOString()).toBe("2027-01-01T06:00:00.000Z");
    expect(facilityDayStart("2027-07-01", zone).toISOString()).toBe("2027-07-01T05:00:00.000Z");
  });

  it("follows the short and long days at daylight saving changes", () => {
    const hours = (date: string) =>
      (facilityDayEnd(date, zone).getTime() + 1 - facilityDayStart(date, zone).getTime()) / 3_600_000;
    expect(hours("2027-03-14")).toBe(23);
    expect(hours("2027-11-07")).toBe(25);
  });
});
