import { formatCalendarDate } from './format-date';

const MANILA_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Manila',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/**
 * An ISO 8601 instant as "29 Nov 2026, 7:03 AM (Manila)": day first, Asia/Manila time, upper-case AM and PM. It is
 * built from the formatter's parts rather than its own pattern, so the server and the browser give the same text.
 * Anything that is not an instant is shown as received.
 */
export function formatInstant(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const parts = new Map(MANILA_PARTS.formatToParts(date).map((part) => [part.type, part.value]));
  const day = formatCalendarDate(`${parts.get('year')}-${parts.get('month')}-${parts.get('day')}`);
  const period = (parts.get('dayPeriod') ?? '').toUpperCase();
  return `${day}, ${parts.get('hour')}:${parts.get('minute')} ${period} (Manila)`;
}
