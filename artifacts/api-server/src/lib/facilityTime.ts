export const DEFAULT_FACILITY_TIME_ZONE = "America/Chicago";

export function facilityTimeZone(): string {
  const configured = process.env.FACILITY_TIME_ZONE?.trim() || DEFAULT_FACILITY_TIME_ZONE;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: configured }).format(new Date());
    return configured;
  } catch {
    return DEFAULT_FACILITY_TIME_ZONE;
  }
}

export function dateInTimeZone(nowMs: number, timeZone = facilityTimeZone()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(nowMs));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

export function facilityDate(nowMs = Date.now()): string {
  return dateInTimeZone(nowMs, facilityTimeZone());
}

/** The instant a facility calendar day begins, allowing for daylight saving. */
export function facilityDayStart(date: string, timeZone = facilityTimeZone()): Date {
  const utcMidnight = Date.parse(`${date}T00:00:00.000Z`);
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const offsetAt = (ms: number) => {
    const parts = format.formatToParts(new Date(ms));
    const value = (type: Intl.DateTimeFormatPartTypes) =>
      Number(parts.find((part) => part.type === type)?.value);
    return Date.UTC(value("year"), value("month") - 1, value("day"), value("hour"), value("minute"), value("second")) - ms;
  };
  return new Date(utcMidnight - offsetAt(utcMidnight - offsetAt(utcMidnight)));
}

/** The last millisecond of a facility calendar day. */
export function facilityDayEnd(date: string, timeZone = facilityTimeZone()): Date {
  const next = new Date(`${date}T12:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  return new Date(facilityDayStart(next.toISOString().slice(0, 10), timeZone).getTime() - 1);
}
