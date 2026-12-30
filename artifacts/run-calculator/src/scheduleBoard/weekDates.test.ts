import { describe, expect, it } from "vitest";
import { addDays, boardDates, mondayOf, weekdayIndex, isWeekend } from "./weekDates";

describe("weekDates", () => {
  it("finds Monday for every day of a week", () => {
    // 2026-12-14 is a Monday.
    for (const d of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]) {
      expect(mondayOf(d)).toBe("2026-12-14");
    }
    expect(mondayOf("2026-12-19")).toBe("2026-12-14"); // Saturday
    expect(mondayOf("2026-12-20")).toBe("2026-12-14"); // Sunday
    expect(mondayOf("2026-12-21")).toBe("2026-12-21");
  });

  it("is stable across month, year and daylight-saving boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(mondayOf("2027-01-01")).toBe("2026-12-28");
  });

  it("shows Monday to Friday and adds weekend days only when they have runs", () => {
    expect(boardDates("2026-12-14")).toEqual([
      "2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18",
    ]);
    expect(boardDates("2026-12-14", new Set(["2026-12-19"]))).toHaveLength(6);
    expect(boardDates("2026-12-14", new Set(["2026-12-19", "2026-12-20"]))).toHaveLength(7);
  });

  it("classifies weekdays", () => {
    expect(weekdayIndex("2026-12-14")).toBe(1);
    expect(isWeekend("2026-12-19")).toBe(true);
    expect(isWeekend("2026-12-18")).toBe(false);
  });
});
