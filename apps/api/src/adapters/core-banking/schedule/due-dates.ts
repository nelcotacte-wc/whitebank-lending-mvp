/**
 * Calendar arithmetic on YYYY-MM-DD strings, in whole integers. It never builds a Date,
 * so the host's timezone cannot shift a due date.
 */

interface CalendarDate {
  readonly year: number;
  readonly month: number; // 1-12
  readonly day: number; // 1-31
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTHS_PER_YEAR = 12;
const FEBRUARY = 2;
const THIRTY_DAY_MONTHS: readonly number[] = [4, 6, 9, 11];

/** Latest accepted year. A 360-month tenor adds 30 years, which must still print as four digits. */
const MAX_YEAR = 9000;

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === FEBRUARY) return isLeapYear(year) ? 29 : 28;
  return THIRTY_DAY_MONTHS.includes(month) ? 30 : 31;
}

function parseIsoDate(value: unknown): CalendarDate | undefined {
  if (typeof value !== 'string') return undefined;
  const match = ISO_DATE.exec(value);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > MAX_YEAR || month < 1 || month > MONTHS_PER_YEAR) return undefined;
  if (day < 1 || day > daysInMonth(year, month)) return undefined;
  return { year, month, day };
}

function formatIsoDate({ year, month, day }: CalendarDate): string {
  const yyyy = String(year).padStart(4, '0');
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/** True for a real calendar date written as YYYY-MM-DD. */
export function isValidIsoDate(value: unknown): value is string {
  return parseIsoDate(value) !== undefined;
}

/**
 * The date `months` calendar months after `date`, on the same day of the month, or the
 * month's last day when it is shorter. Always counted from the original day, so
 * 2027-01-31 plus 1 is 2027-02-28 but plus 2 is 2027-03-31.
 */
export function addMonthsClamped(date: string, months: number): string {
  const start = parseIsoDate(date);
  if (!start) throw new RangeError('Expected a calendar date written as YYYY-MM-DD');
  if (!Number.isInteger(months) || months < 0) {
    throw new RangeError('Expected a whole, non-negative number of months');
  }
  const monthIndex = start.year * MONTHS_PER_YEAR + (start.month - 1) + months;
  const year = Math.floor(monthIndex / MONTHS_PER_YEAR);
  const month = (monthIndex % MONTHS_PER_YEAR) + 1;
  const day = Math.min(start.day, daysInMonth(year, month));
  return formatIsoDate({ year, month, day });
}

/** Due dates of instalments 1 to `tenorMonths`: the value date plus k months. */
export function dueDatesFor(valueDate: string, tenorMonths: number): string[] {
  return Array.from({ length: tenorMonths }, (_, index) => addMonthsClamped(valueDate, index + 1));
}

/** The maturity date is the last instalment's due date. */
export function maturityDateFor(valueDate: string, tenorMonths: number): string {
  return addMonthsClamped(valueDate, tenorMonths);
}
