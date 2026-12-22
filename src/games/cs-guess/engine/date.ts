export interface CalendarDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAYS_IN_MONTH = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function getDaysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) {
    return 29;
  }
  return DAYS_IN_MONTH[month] ?? 0;
}

/**
 * Parses a YYYY-MM-DD calendar date using pure integer arithmetic.
 * Avoids `new Date(str)` to prevent UTC timezone shift bugs.
 */
export function parseCalendarDate(iso: string): CalendarDate | null {
  const match = ISO_DATE_PATTERN.exec(iso);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12) {
    return null;
  }
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) {
    return null;
  }
  return { year, month, day };
}

export function isValidCalendarDate(iso: string): boolean {
  return parseCalendarDate(iso) !== null;
}

export function formatCalendarDate(date: CalendarDate): string {
  const y = String(date.year).padStart(4, '0');
  const m = String(date.month).padStart(2, '0');
  const d = String(date.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalDate(now: Date): string {
  return formatCalendarDate({
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  });
}

export function compareCalendarDates(a: string, b: string): number {
  const da = parseCalendarDate(a);
  const db = parseCalendarDate(b);
  if (!da || !db) {
    throw new Error(`Invalid calendar date comparison: "${a}" vs "${b}"`);
  }
  if (da.year !== db.year) {
    return da.year - db.year;
  }
  if (da.month !== db.month) {
    return da.month - db.month;
  }
  return da.day - db.day;
}

/**
 * Computes age in full years on `referenceDate`.
 * Feb 29 birthdays turn a year older on Mar 1 in non-leap years because
 * `month === 2 && day (28) >= 29` is false while `month (3) > 2` is true.
 */
export function calculateAge(birthDate: string, referenceDate: string): number {
  const birth = parseCalendarDate(birthDate);
  const ref = parseCalendarDate(referenceDate);
  if (!birth || !ref) {
    throw new Error(`Invalid date in calculateAge: birth="${birthDate}", ref="${referenceDate}"`);
  }
  const hadBirthday =
    ref.month > birth.month ||
    (ref.month === birth.month && ref.day >= birth.day);
  return ref.year - birth.year - (hadBirthday ? 0 : 1);
}
