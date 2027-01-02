/**
 * The calendar date on this machine, which is what the app in the browser treats
 * as "today". `toISOString()` gives the UTC date instead, which is already
 * tomorrow every evening at the facility.
 */
export function localDay(value: Date = new Date()): string {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}
