/** All business logic runs on Western Indonesia Time (UTC+7, no daylight saving). */
export const WIB_OFFSET = 7 * 60 * 60 * 1000;
export const MINUTE = 60 * 1000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** "2026-12-19" for the WIB calendar day of a timestamp. */
export function dayKey(ms: number): string {
  return new Date(ms + WIB_OFFSET).toISOString().slice(0, 10);
}

/** Hour of day (0-23) in WIB. */
export function wibHour(ms: number): number {
  return new Date(ms + WIB_OFFSET).getUTCHours();
}

/** Timestamp of a WIB wall-clock time on the given day key. */
export function wibTime(day: string, hour: number, minute = 0): number {
  return Date.parse(`${day}T00:00:00Z`) - WIB_OFFSET + hour * HOUR + minute * MINUTE;
}

export function addDays(day: string, n: number): string {
  return dayKey(wibTime(day, 12) + n * DAY);
}

/** Start of the next full WIB hour strictly after `ms`. */
export function nextHour(ms: number): number {
  return Math.floor((ms + WIB_OFFSET) / HOUR) * HOUR + HOUR - WIB_OFFSET;
}
