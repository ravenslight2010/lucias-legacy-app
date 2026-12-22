// Week math for the schedule board. All dates are facility-local "YYYY-MM-DD"
// strings; arithmetic runs in UTC on the calendar date only, so a device's
// timezone or a daylight-saving change can never shift a column.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toUtcMs(date: string): number {
  const m = ISO_DATE.exec(date);
  if (!m) throw new Error(`Invalid date: ${date}`);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

function fromUtcMs(ms: number): string {
  const d = new Date(ms);
  const y = String(d.getUTCFullYear()).padStart(4, "0");
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${mo}-${da}`;
}

export function addDays(date: string, days: number): string {
  return fromUtcMs(toUtcMs(date) + days * 86_400_000);
}

/** 0 = Sunday ... 6 = Saturday. */
export function weekdayIndex(date: string): number {
  return new Date(toUtcMs(date)).getUTCDay();
}

export function isWeekend(date: string): boolean {
  const w = weekdayIndex(date);
  return w === 0 || w === 6;
}

/** Monday of the week containing `date`. Saturday and Sunday belong to the week that just ended. */
export function mondayOf(date: string): string {
  const w = weekdayIndex(date);
  return addDays(date, -((w + 6) % 7));
}

/**
 * Columns for one week: Monday to Friday, plus Saturday and/or Sunday only when
 * `datesWithRuns` says that day has runs, so planned weekend work never hides.
 */
export function boardDates(monday: string, datesWithRuns: ReadonlySet<string> = new Set()): string[] {
  const out: string[] = [];
  for (let i = 0; i < 5; i++) out.push(addDays(monday, i));
  for (const offset of [5, 6]) {
    const d = addDays(monday, offset);
    if (datesWithRuns.has(d)) out.push(d);
  }
  return out;
}

export function weekLabel(monday: string): string {
  const friday = addDays(monday, 4);
  const fmt = (d: string) => {
    const dt = new Date(toUtcMs(d));
    return dt.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  };
  return `${fmt(monday)} – ${fmt(friday)}`;
}

export function weekdayShort(date: string): string {
  return new Date(toUtcMs(date)).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
}

export function dayOfMonth(date: string): string {
  return String(new Date(toUtcMs(date)).getUTCDate());
}
