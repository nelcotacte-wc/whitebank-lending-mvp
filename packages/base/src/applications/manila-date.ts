/** The bank's calendar: age and the decision date are read in Philippine time (design D5). */
export const DECISION_TIME_ZONE = 'Asia/Manila';

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** The calendar date of an instant in Asia/Manila, as YYYY-MM-DD. */
export function manilaDate(instant: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: DECISION_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: 'year' | 'month' | 'day'): string => {
    const found = parts.find((entry) => entry.type === type);
    if (!found) {
      throw new Error(`Could not read the ${type} of the decision date`);
    }
    return found.value;
  };
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** Whole years between two ISO dates: the birthday counts on the day itself. */
export function ageOn(dateOfBirth: string, onDate: string): number {
  const born = ISO_DATE.exec(dateOfBirth);
  const on = ISO_DATE.exec(onDate);
  if (!born || !on) {
    throw new RangeError('Expected ISO dates (YYYY-MM-DD)');
  }
  const [bornYear, bornMonth, bornDay] = [Number(born[1]), Number(born[2]), Number(born[3])];
  const [onYear, onMonth, onDay] = [Number(on[1]), Number(on[2]), Number(on[3])];
  const birthdayPassed = onMonth > bornMonth || (onMonth === bornMonth && onDay >= bornDay);
  return onYear - bornYear - (birthdayPassed ? 0 : 1);
}
