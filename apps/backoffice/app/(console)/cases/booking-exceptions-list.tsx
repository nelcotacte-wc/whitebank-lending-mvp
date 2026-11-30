import { BOOKING_EXCEPTION_LABELS, type BookingExceptionRow } from '@whitebank-lending-mvp/core/api';
import { DataTable, type DataTableColumn, EmptyState, LINK_CLASS, Money, StatusPill } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { NO_VALUE } from '../no-value';
import { newestFirst } from './newest-first';

const LIST_NAME = 'Booking exceptions, newest first';
const EMPTY_TEXT =
  'There are no booking exceptions. Failed bookings, and booked cases that have no payout yet, are listed here.';

/** The case page's wording of the exception: "Booking failed", "Booked, not yet disbursed" or "Booked, payout not started". */
function exceptionLabel(row: BookingExceptionRow): string {
  return BOOKING_EXCEPTION_LABELS[row.bookingException.kind];
}

/** The latest failed attempt's cause ("timeout", "rejected (ALREADY_BOOKED)"), or a dash when no attempt was made. */
function causeText(row: BookingExceptionRow): string {
  return row.bookingException.cause?.text ?? NO_VALUE;
}

function Reference({ row, stretch = false }: { readonly row: BookingExceptionRow; readonly stretch?: boolean }) {
  return (
    <Link href={`/cases/${row.id}`} className={`${LINK_CLASS} whitespace-nowrap font-mono${stretch ? ' after:absolute after:inset-0' : ''}`}>
      {row.reference}
    </Link>
  );
}

const COLUMNS: readonly DataTableColumn<BookingExceptionRow>[] = [
  { key: 'reference', label: 'Reference', reference: true, render: (row) => <Reference row={row} /> },
  { key: 'applicant', label: 'Applicant', render: (row) => <span className="break-words font-bold">{row.applicantName}</span> },
  {
    key: 'amount',
    label: 'Loan',
    render: (row) => (
      <>
        <Money amount={row.amount} className="font-bold" />{' '}
        <span className="block text-[0.813rem] font-medium text-muted-foreground">over {row.tenorMonths} months</span>
      </>
    ),
  },
  { key: 'status', label: 'Status', compact: true, render: (row) => <StatusPill status={row.status} /> },
  { key: 'exception', label: 'Booking exception', render: (row) => <span className="break-words font-bold">{exceptionLabel(row)}</span> },
  { key: 'cause', label: 'Cause', render: (row) => <span className="break-words text-[0.844rem] text-muted-foreground">{causeText(row)}</span> },
];

function renderCard(row: BookingExceptionRow) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Reference row={row} stretch />
        <StatusPill status={row.status} />
      </div>
      <p className="break-words font-bold">{row.applicantName}</p>
      <p className="text-sm font-semibold">
        <Money amount={row.amount} /> over {row.tenorMonths} months
      </p>
      <p className="break-words text-sm font-bold">{exceptionLabel(row)}</p>
      {row.bookingException.cause ? <p className="break-words text-sm text-muted-foreground">Cause: {causeText(row)}</p> : null}
    </>
  );
}

/**
 * The cases that need loan operations' attention after booking: a failed booking, a booked case whose payout failed
 * and a booked case whose payout never started. A table from 1024 px up and stacked cards below it, with the same
 * fields. The wording is the case page's; the API decided which cases are listed.
 */
export function BookingExceptionsList({
  rows,
  emptyText = EMPTY_TEXT,
}: {
  readonly rows: readonly BookingExceptionRow[];
  /** What an empty list says; a page past the first, or one with older cases still to scan, words it differently. */
  readonly emptyText?: string | undefined;
}) {
  const sorted = newestFirst(rows);
  if (sorted.length === 0) {
    return <EmptyState>{emptyText}</EmptyState>;
  }
  return <DataTable columns={COLUMNS} rows={sorted} caption={LIST_NAME} rowKey={(row) => row.id} renderCard={renderCard} />;
}
