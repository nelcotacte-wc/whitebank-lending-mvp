import { ApplicationListView, type ApplicationSummary, type BookingExceptionRow, Role } from '@whitebank-lending-mvp/core/api';
import { Alert, Button, EmptyState, GradeBadge, LINK_CLASS, Money, PrototypeLabel, StatusPill } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { NO_VALUE } from '../no-value';
import { BookingExceptionsList } from './booking-exceptions-list';
import { newestFirst } from './newest-first';

export interface CaseListViewProps {
  readonly cases: readonly ApplicationSummary[];
  /** The signed-in role. It only words the empty state and offers "New application"; the API decided what is listed. */
  readonly role: Role;
  /** When set, the "Booking exceptions" tab is chosen and these rows are listed instead of `cases`. */
  readonly exceptions?: readonly BookingExceptionRow[] | undefined;
  /** A status notice from the allow-list in `list-notice.ts` (for example after a return), never raw text from the URL. */
  readonly notice?: string | null | undefined;
}

/** The roles that work booked cases, and so get the "Booking exceptions" tab. */
export function seesBookingExceptions(role: Role): boolean {
  return role === Role.LoanOperations || role === Role.LoanOperationsSupervisor;
}

export const BOOKING_EXCEPTIONS_HREF = `/cases?view=${ApplicationListView.BookingExceptions}`;
const BOOKING_EXCEPTIONS_HEADING = 'Booking exceptions';

const TAB_CLASS =
  'inline-flex min-h-touch items-center border-b-2 px-3 font-medium focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';

/** Two links, not client-side tabs: each view is its own page load, so the API alone decides what is listed. */
function ListTabs({ exceptionsChosen }: { readonly exceptionsChosen: boolean }) {
  return (
    <nav aria-label="Case list views">
      <ul role="list" className="flex flex-wrap gap-2 border-b border-border">
        <li>
          <Link
            href="/cases"
            aria-current={exceptionsChosen ? undefined : 'page'}
            className={`${TAB_CLASS} ${exceptionsChosen ? 'border-transparent text-muted-foreground hover:text-foreground' : 'border-primary'}`}
          >
            All cases
          </Link>
        </li>
        <li>
          <Link
            href={BOOKING_EXCEPTIONS_HREF}
            aria-current={exceptionsChosen ? 'page' : undefined}
            className={`${TAB_CLASS} ${exceptionsChosen ? 'border-primary' : 'border-transparent text-muted-foreground hover:text-foreground'}`}
          >
            Booking exceptions
          </Link>
        </li>
      </ul>
    </nav>
  );
}

const EMPTY_STATE: Readonly<Record<Role, string>> = {
  loan_officer: 'No applications yet. Start one with "New application".',
  approver: 'There are no cases to show. Cases reach approvers once a loan officer recommends them.',
  loan_operations: 'There are no cases to show. Cases reach loan operations from offer acceptance.',
  loan_operations_supervisor: 'There are no cases to show. Cases reach loan operations from offer acceptance.',
  tenant_admin: 'There are no cases to show for this role.',
};

interface CaseListBodyProps {
  readonly rows: readonly ApplicationSummary[];
  readonly role: Role;
  readonly exceptions: readonly BookingExceptionRow[] | undefined;
}

function Reference({ item }: { readonly item: ApplicationSummary }) {
  return (
    <Link href={`/cases/${item.id}`} className={`${LINK_CLASS} whitespace-nowrap font-mono`}>
      {item.reference}
    </Link>
  );
}

/** The list under the tabs: the booking exceptions, the empty state, or every case as a table and as cards. */
function CaseListBody({ rows, role, exceptions }: CaseListBodyProps) {
  if (exceptions !== undefined) {
    return (
      <>
        <h2 className="text-xl font-semibold">{BOOKING_EXCEPTIONS_HEADING}</h2>
        <BookingExceptionsList rows={exceptions} />
      </>
    );
  }
  if (rows.length === 0) {
    return <EmptyState>{EMPTY_STATE[role]}</EmptyState>;
  }
  return (
    <>
      <table className="hidden w-full border-collapse text-left text-sm md:table">
        <caption className="sr-only">Cases, newest first</caption>
        <thead>
          <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
            <th scope="col" className="py-2 pr-3 font-medium">Reference</th>
            <th scope="col" className="py-2 pr-3 font-medium">Applicant</th>
            <th scope="col" className="py-2 pr-3 font-medium">Amount and tenor</th>
            <th scope="col" className="py-2 pr-3 font-medium">Status</th>
            <th scope="col" className="py-2 pr-3 font-medium">Grade</th>
            <th scope="col" className="py-2 font-medium">First reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={item.id} className="border-b border-border align-top hover:bg-accent-soft">
              <td className="py-2 pr-3"><Reference item={item} /></td>
              <td className="break-words py-2 pr-3">{item.applicantName}</td>
              <td className="py-2 pr-3">
                <Money amount={item.amount} /> over {item.tenorMonths} months
              </td>
              <td className="py-2 pr-3"><StatusPill status={item.status} /></td>
              <td className="py-2 pr-3">{item.grade ? <GradeBadge grade={item.grade} /> : NO_VALUE}</td>
              <td className="break-words py-2">{item.firstReason ?? NO_VALUE}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <ul aria-label="Cases, newest first" role="list" className="flex flex-col gap-3 md:hidden">
        {rows.map((item) => (
          <li key={item.id} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-4 text-card-foreground">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Reference item={item} />
              <StatusPill status={item.status} />
            </div>
            <p className="break-words font-medium">{item.applicantName}</p>
            <p className="text-sm">
              <Money amount={item.amount} /> over {item.tenorMonths} months
            </p>
            <p className="flex items-center gap-2 text-sm">
              {/* The badge is named "Grade C" on its own, so the visible label is hidden from a screen reader; "—" has no name, so it keeps the label. */}
              <span aria-hidden={item.grade ? 'true' : undefined}>Grade</span> {item.grade ? <GradeBadge grade={item.grade} /> : NO_VALUE}
            </p>
            {item.firstReason ? <p className="break-words text-sm text-muted-foreground">{item.firstReason}</p> : null}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The case list: a table from 768 px up and stacked cards below it. Both show the same fields. */
export function CaseListView({ cases, role, exceptions, notice = null }: CaseListViewProps) {
  const rows = newestFirst(cases);
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 p-4 sm:p-8">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-col items-start gap-2">
          <h1 className="font-display text-2xl font-semibold">Cases</h1>
          <PrototypeLabel />
          <Link href="/" className={LINK_CLASS}>
            Back to the console home
          </Link>
        </div>
        {role === Role.LoanOfficer ? (
          <Button asChild>
            <Link href="/applications/new">New application</Link>
          </Button>
        ) : null}
      </header>

      {notice !== null ? (
        <Alert variant="success">{notice}</Alert>
      ) : null}

      {seesBookingExceptions(role) ? <ListTabs exceptionsChosen={exceptions !== undefined} /> : null}

      <CaseListBody rows={rows} role={role} exceptions={exceptions} />
    </main>
  );
}
