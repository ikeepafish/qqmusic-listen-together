/**
 * Shared timezone utilities (used by both Node backend and Vite client).
 *
 * All calendar/day boundaries and displayed timestamps are computed in `APP_TIMEZONE`
 * (defaults to `Asia/Shanghai`) via `Intl.DateTimeFormat`, while SQLite stores UTC epoch ms.
 */

const envTimeZone =
  typeof process !== "undefined" && process.env?.APP_TIMEZONE
    ? process.env.APP_TIMEZONE.trim()
    : "";

export const APP_TIMEZONE: string = envTimeZone || "Asia/Shanghai";

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

if (!isValidTimeZone(APP_TIMEZONE)) {
  throw new Error(`Invalid IANA time zone for APP_TIMEZONE: ${JSON.stringify(APP_TIMEZONE)}`);
}

export function nowMs(): number {
  return Date.now();
}

export interface ZonedParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 = Sunday, 1 = Monday ... 6 = Saturday */
  weekday: number;
}

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const formatterCache = new Map<string, Intl.DateTimeFormat>();

function formatter(options: Intl.DateTimeFormatOptions, tz: string): Intl.DateTimeFormat {
  const key = `${tz}|${JSON.stringify(options)}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", { ...options, timeZone: tz });
    formatterCache.set(key, f);
  }
  return f;
}

export function zonedParts(ts: number, tz: string = APP_TIMEZONE): ZonedParts {
  const parts = formatter(
    {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    },
    tz,
  ).formatToParts(new Date(ts));

  const got: Record<string, string> = {};
  for (const p of parts) got[p.type] = p.value;

  return {
    year: Number(got.year),
    month: Number(got.month),
    day: Number(got.day),
    hour: Number(got.hour),
    minute: Number(got.minute),
    second: Number(got.second),
    weekday: WEEKDAY_INDEX[got.weekday] ?? 0,
  };
}

function offsetMsAt(ts: number, tz: string): number {
  const p = zonedParts(ts, tz);
  const asIfUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asIfUtc - (ts - (((ts % 1000) + 1000) % 1000));
}

export function zonedToMs(
  year: number,
  month: number,
  day: number,
  hour = 0,
  minute = 0,
  second = 0,
  tz: string = APP_TIMEZONE,
): number {
  const wall = Date.UTC(year, month - 1, day, hour, minute, second);
  let ts = wall - offsetMsAt(wall, tz);
  ts = wall - offsetMsAt(ts, tz);
  return ts;
}

export function dayKey(ts: number, tz: string = APP_TIMEZONE): string {
  const p = zonedParts(ts, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

export function startOfDay(ts: number, tz: string = APP_TIMEZONE): number {
  const p = zonedParts(ts, tz);
  return zonedToMs(p.year, p.month, p.day, 0, 0, 0, tz);
}

export function endOfDay(ts: number, tz: string = APP_TIMEZONE): number {
  return addDays(startOfDay(ts, tz), 1, tz);
}

export function addDays(ts: number, days: number, tz: string = APP_TIMEZONE): number {
  const p = zonedParts(ts, tz);
  return zonedToMs(p.year, p.month, p.day + days, p.hour, p.minute, p.second, tz);
}

export function isSameDay(a: number, b: number, tz: string = APP_TIMEZONE): boolean {
  return dayKey(a, tz) === dayKey(b, tz);
}

export function dayDiff(a: number, b: number, tz: string = APP_TIMEZONE): number {
  const DAY = 86_400_000;
  return Math.round((startOfDay(b, tz) - startOfDay(a, tz)) / DAY);
}

export function hourOfDay(ts: number, tz: string = APP_TIMEZONE): number {
  return zonedParts(ts, tz).hour;
}

export function formatHm(ts: number, tz: string = APP_TIMEZONE): string {
  const p = zonedParts(ts, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

export function formatSlashDate(
  year: number,
  month: number,
  day: number,
  now: number = nowMs(),
  tz: string = APP_TIMEZONE,
): string {
  const md = `${pad(month)}/${pad(day)}`;
  return year === zonedParts(now, tz).year ? md : `${pad(year % 100)}/${md}`;
}

export function formatDotMonthDay(
  year: number,
  month: number,
  day: number,
  now: number = nowMs(),
  tz: string = APP_TIMEZONE,
): string {
  const md = `${pad(month)}.${pad(day)}`;
  return year === zonedParts(now, tz).year ? md : `${pad(year % 100)}.${md}`;
}

export function formatTicketStamp(ts: number, now: number = nowMs(), tz: string = APP_TIMEZONE): string {
  const p = zonedParts(ts, tz);
  const day =
    p.year === zonedParts(now, tz).year
      ? `${pad(p.month)}.${pad(p.day)}`
      : formatDotDate(p.year, p.month, p.day);
  return `${day} ${formatHm(ts, tz)}`;
}

export function formatNoteDay(ts: number, now: number = nowMs(), tz: string = APP_TIMEZONE): string {
  return formatTicketStamp(ts, now, tz).split(" ")[0]!;
}

export function formatShortDate(
  ts: number,
  now: number = nowMs(),
  tz: string = APP_TIMEZONE,
): string {
  const p = zonedParts(ts, tz);
  return formatSlashDate(p.year, p.month, p.day, now, tz);
}

export function formatDotDate(year: number, month: number, day: number | null = null): string {
  return day === null ? `${year}.${pad(month)}` : `${year}.${pad(month)}.${pad(day)}`;
}

export function formatDotDay(ts: number, tz: string = APP_TIMEZONE): string {
  const p = zonedParts(ts, tz);
  return formatDotDate(p.year, p.month, p.day);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatLeft(ms: number): string {
  const minutes = Math.ceil(ms / 60_000);
  if (minutes < 1) return "不到 1 分";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} 分`;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}
