import { BOOKING_EXCEPTION_LABELS, type BookingExceptionRow } from '@whitebank-lending-mvp/core/api';
import { Card, CardContent, Money, StatusPill } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { NO_VALUE } from '../no-value';
import { LINK_CLASS } from '../problem-view';

const LIST_NAME = 'Booking exceptions, newest first';
const EMPTY_TEXT =
  'There are no booking exceptions. Failed bookings, and booked cases that have no payout yet, are listed here.';

/** Newest first, whatever order the API used. */
function newestFirst(rows: readonly BookingExceptionRow[]): readonly BookingExceptionRow[] {
  return [...rows].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** The case page's wording of the exception: "Booking failed", "Booked, not yet disbursed" or "Booked, payout not started". */
function exceptionLabel(row: BookingExceptionRow): string {
  return BOOKING_EXCEPTION_LABELS[row.bookingException.kind];
}

/** The latest failed attempt's cause ("timeout", "rejected (ALREADY_BOOKED)"), or a dash when no attempt was made. */
function causeText(row: BookingExceptionRow): string {
  return row.bookingException.cause?.text ?? NO_VALUE;
}

function Reference({ row }: { readonly row: BookingExceptionRow }) {
  return (
    <Link href={`/cases/${row.id}`} className={LINK_CLASS}>
      {row.reference}
    </Link>
  );
}

/**
 * The cases that need loan operations' attention after booking: a failed booking, a booked case whose payout failed
 * and a booked case whose payout never started. A table from 768 px up and stacked cards below it, with the same
 * fields. The wording is the case page's; the API decided which cases are listed.
 */
export function BookingExceptionsList({ rows }: { readonly rows: readonly BookingExceptionRow[] }) {
  const sorted = newestFirst(rows);
  if (sorted.length === 0) {
    return (
      <Card>
        <CardContent className="p-4 sm:p-6">
          <p role="status">{EMPTY_TEXT}</p>
        </CardContent>
      </Card>
    );
  }
  return (
    <>
      <table className="hidden w-full border-collapse text-left text-sm md:table">
        <caption className="sr-only">{LIST_NAME}</caption>
        <thead>
          <tr className="border-b border-border">
            <th scope="col" className="py-2 pr-3 font-medium">Reference</th>
            <th scope="col" className="py-2 pr-3 font-medium">Applicant</th>
            <th scope="col" className="py-2 pr-3 font-medium">Amount and tenor</th>
            <th scope="col" className="py-2 pr-3 font-medium">Status</th>
            <th scope="col" className="py-2 pr-3 font-medium">Booking exception</th>
            <th scope="col" className="py-2 font-medium">Cause</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.id} className="border-b border-border align-top">
              <td className="py-2 pr-3"><Reference row={row} /></td>
              <td className="break-words py-2 pr-3">{row.applicantName}</td>
              <td className="py-2 pr-3">
                <Money amount={row.amount} /> over {row.tenorMonths} months
              </td>
              <td className="py-2 pr-3"><StatusPill status={row.status} /></td>
              <td className="break-words py-2 pr-3 font-medium">{exceptionLabel(row)}</td>
              <td className="break-words py-2">{causeText(row)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul aria-label={LIST_NAME} role="list" className="flex flex-col gap-3 md:hidden">
        {sorted.map((row) => (
          <li key={row.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Reference row={row} />
              <StatusPill status={row.status} />
            </div>
            <p className="break-words font-medium">{row.applicantName}</p>
            <p className="text-sm">
              <Money amount={row.amount} /> over {row.tenorMonths} months
            </p>
            <p className="break-words text-sm font-medium">{exceptionLabel(row)}</p>
            {row.bookingException.cause ? (
              <p className="break-words text-sm text-muted-foreground">Cause: {causeText(row)}</p>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
