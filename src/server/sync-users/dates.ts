/**
 * Jalali/Gregorian helpers for the users-sync page.
 *
 * SQL `date` columns arrive as JS `Date` at UTC midnight, so every conversion
 * here reads UTC fields. The UI/DB contract uses `YYYY/MM/DD` Jalali strings
 * (same format as the desktop app's `PersianDateConverter`).
 */
import moment from "jalali-moment";

const PERSIAN_FORMAT = new Intl.DateTimeFormat("en-US-u-ca-persian-nu-latn", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const PERSIAN_TEHRAN_FORMAT = new Intl.DateTimeFormat(
  "en-US-u-ca-persian-nu-latn",
  { timeZone: "Asia/Tehran", year: "numeric", month: "numeric", day: "numeric" },
);

type PersianParts = { year: number; month: number; day: number };

function partsFrom(date: Date, formatter: Intl.DateTimeFormat): PersianParts {
  const parts = formatter.formatToParts(date);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);
  const day = Number(parts.find((part) => part.type === "day")?.value);
  return { year, month, day };
}

/** Jalali date for a UTC-midnight `Date` (SQL `date` columns). */
export function toPersianDateString(date: Date): string {
  const { year, month, day } = partsFrom(date, PERSIAN_FORMAT);
  return `${year}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

/** Current Jalali year/month in Tehran, used as the page default. */
export function todayJalali(): { year: number; month: number } {
  const { year, month } = partsFrom(new Date(), PERSIAN_TEHRAN_FORMAT);
  return { year, month };
}

export function formatJalaliMonth(year: number, month: number): string {
  return `${year}/${String(month).padStart(2, "0")}`;
}

/** Move `delta` months across Jalali year boundaries (month is 1–12). */
export function shiftJalaliMonth(
  year: number,
  month: number,
  delta: number,
): { year: number; month: number } {
  const zeroBased = year * 12 + (month - 1) + delta;
  const nextYear = Math.floor(zeroBased / 12);
  const nextMonth = zeroBased - nextYear * 12 + 1;
  return { year: nextYear, month: nextMonth };
}

/** UTC calendar-day key (`YYYY-MM-DD`) for a SQL `date` value. */
export function utcDayKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export type ParsedDbDate = {
  /** Normalized UTC date. */
  date: Date;
  /** `YYYY-MM-DD` UTC key used to group upload batches. */
  key: string;
  /** Persian `YYYY/MM/DD` display string. */
  persian: string;
};

function utcDate(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month - 1, day));
}

function fromJalaliText(text: string): Date | null {
  const normalized = text
    .replace(/-/gu, "/")
    .replace(/\./gu, "/")
    .replace(/\\/gu, "/");
  const parts = normalized.split("/").filter(Boolean);
  if (parts.length < 3) return null;

  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 1300 ||
    year > 1600 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return null;
  }

  try {
    const gregorian = moment(`${year}/${month}/${day}`, "jYYYY/jM/jD");
    if (!gregorian.isValid()) return null;
    return utcDate(gregorian.year(), gregorian.month() + 1, gregorian.date());
  } catch {
    return null;
  }
}

/**
 * Parses the shapes the desktop reader accepts: SQL `Date`, ISO Gregorian text,
 * or Jalali text (`1404/7/15`, `1404-07-15`, Persian digits).
 */
export function parseDbDate(raw: unknown): ParsedDbDate | null {
  if (raw === null || raw === undefined) return null;

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const date = utcDate(
      raw.getUTCFullYear(),
      raw.getUTCMonth() + 1,
      raw.getUTCDate(),
    );
    return { date, key: utcDayKey(date), persian: toPersianDateString(date) };
  }

  const text = String(raw).trim();
  if (!text || /^null$/iu.test(text) || text === "-" || text === "_") {
    return null;
  }

  // ISO / Gregorian text first, but never accept a Jalali year as Gregorian.
  const isoMatch = text.match(/^(\d{4})-(\d{2})-(\d{2})/u);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    if (year >= 1700) {
      const date = utcDate(year, Number(isoMatch[2]), Number(isoMatch[3]));
      return { date, key: utcDayKey(date), persian: toPersianDateString(date) };
    }
  }

  const jalali = fromJalaliText(text);
  if (jalali) {
    return {
      date: jalali,
      key: utcDayKey(jalali),
      persian: toPersianDateString(jalali),
    };
  }

  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime()) && parsed.getUTCFullYear() >= 1700) {
    const date = utcDate(
      parsed.getUTCFullYear(),
      parsed.getUTCMonth() + 1,
      parsed.getUTCDate(),
    );
    return { date, key: utcDayKey(date), persian: toPersianDateString(date) };
  }

  return null;
}
