import { ApplicationListView, type ApplicationSummary, type BookingExceptionRow, Role, ROLE_LABELS } from '@whitebank-lending-mvp/core/api';
import { Alert, Button, DataTable, type DataTableColumn, EmptyState, GradeBadge, LINK_CLASS, Money, PageHeader, PageLinks, StatusPill, Tabs } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import { NO_VALUE } from '../no-value';
import { FocusOnMount } from '../focus-on-mount';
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
  /** The signed-in user's display name, for the header's context line. */
  readonly userName?: string | undefined;
  /** The case id to page from for "Show older cases", when the API named a next page. */
  readonly nextCursor?: string | null | undefined;
  /** True when this is a page after the first (the address carries a cursor), which shows "Back to newest". */
  readonly paged?: boolean | undefined;
  /** The cursor of this page, when paged. It keys the focus move, so each page after the first moves focus again. */
  readonly cursor?: string | undefined;
}

/** How many cases the list asks for, and says it shows, per page. */
export const CASE_LIST_PAGE_SIZE = 20;
const PAGE_NOTE = `Newest first, ${CASE_LIST_PAGE_SIZE} per page.`;
const NO_OLDER_CASES = 'There are no older cases to show.';
const NO_EXCEPTIONS_YET_ON_PAGE = 'No booking exceptions on this page yet.';
const NO_OLDER_EXCEPTIONS = 'There are no older booking exceptions.';

/** The roles that work booked cases, and so get the "Booking exceptions" tab. */
export function seesBookingExceptions(role: Role): boolean {
  return role === Role.LoanOperations || role === Role.LoanOperationsSupervisor;
}

export const BOOKING_EXCEPTIONS_HREF = `/cases?view=${ApplicationListView.BookingExceptions}`;
const CASES_HEADING_ID = 'cases-heading';
const BOOKING_EXCEPTIONS_HEADING = 'Booking exceptions';

const LIST_TABS = [
  { label: 'All cases', href: '/cases' },
  { label: 'Booking exceptions', href: BOOKING_EXCEPTIONS_HREF },
] as const;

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
  readonly hasOlder: boolean;
  readonly paged: boolean;
}

const COLUMNS: readonly DataTableColumn<ApplicationSummary>[] = [
  { key: 'reference', label: 'Reference', reference: true, render: (item) => <Reference item={item} /> },
  { key: 'applicant', label: 'Applicant', render: (item) => <span className="break-words font-bold">{item.applicantName}</span> },
  {
    key: 'amount',
    label: 'Loan',
    render: (item) => (
      <>
        <Money amount={item.amount} className="font-bold" />{' '}
        <span className="block text-[0.813rem] font-medium text-muted-foreground">over {item.tenorMonths} months</span>
      </>
    ),
  },
  { key: 'status', label: 'Status', compact: true, render: (item) => <StatusPill status={item.status} /> },
  { key: 'grade', label: 'Grade', compact: true, render: (item) => (item.grade ? <GradeBadge grade={item.grade} /> : NO_VALUE) },
  { key: 'reason', label: 'Reason', render: (item) => <span className="break-words text-[0.844rem] text-muted-foreground">{item.firstReason ?? NO_VALUE}</span> },
];

function renderCard(item: ApplicationSummary) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Reference item={item} stretch />
        <StatusPill status={item.status} />
      </div>
      <p className="break-words font-bold">{item.applicantName}</p>
      <p className="text-sm font-semibold">
        <Money amount={item.amount} /> over {item.tenorMonths} months
      </p>
      <p className="flex items-center gap-2 text-sm">
        {/* The badge is named "Grade C" on its own, so the visible label is hidden from a screen reader; "—" has no name, so it keeps the label. */}
        <span aria-hidden={item.grade ? 'true' : undefined} className="text-[0.813rem] text-muted-foreground">Grade</span> {item.grade ? <GradeBadge grade={item.grade} /> : NO_VALUE}
      </p>
      {item.firstReason ? <p className="break-words border-t border-secondary pt-2 text-[0.844rem] text-muted-foreground">{item.firstReason}</p> : null}
    </>
  );
}

/** `stretch` lets the link's hit area cover the whole card, so the card is tappable while the reference stays the one link. */
function Reference({ item, stretch = false }: { readonly item: ApplicationSummary; readonly stretch?: boolean }) {
  return (
    <Link href={`/cases/${item.id}`} className={`${LINK_CLASS} whitespace-nowrap font-mono${stretch ? ' after:absolute after:inset-0' : ''}`}>
      {item.reference}
    </Link>
  );
}

/** The list under the tabs: the booking exceptions, the empty state, or every case as a table and as cards. */
function CaseListBody({ rows, role, exceptions, hasOlder, paged }: CaseListBodyProps) {
  if (exceptions !== undefined) {
    // An empty page that still has older cases to scan is not the end of the list.
    const emptyText = hasOlder ? NO_EXCEPTIONS_YET_ON_PAGE : paged ? NO_OLDER_EXCEPTIONS : undefined;
    return (
      <>
        <h2 className="sr-only">{BOOKING_EXCEPTIONS_HEADING}</h2>
        <BookingExceptionsList rows={exceptions} emptyText={emptyText} />
      </>
    );
  }
  if (rows.length === 0) {
    // "No applications yet" is for a list that has never had a case; a page past the first has older ones.
    return <EmptyState>{paged ? NO_OLDER_CASES : EMPTY_STATE[role]}</EmptyState>;
  }
  return <DataTable columns={COLUMNS} rows={rows} caption="Cases, newest first" rowKey={(item) => item.id} renderCard={renderCard} />;
}

/** The case list: a table from 1024 px up and stacked cards below it. Both show the same fields. */
export function CaseListView({ cases, role, exceptions, notice = null, userName, nextCursor = null, paged = false, cursor }: CaseListViewProps) {
  const rows = newestFirst(cases);
  const tabHref = exceptions !== undefined ? BOOKING_EXCEPTIONS_HREF : '/cases';
  const joiner = tabHref.includes('?') ? '&' : '?';
  const olderHref = nextCursor !== null ? `${tabHref}${joiner}cursor=${nextCursor}` : undefined;
  const newestHref = paged ? tabHref : undefined;
  const hasRows = (exceptions ?? rows).length > 0;
  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4 sm:p-8 md:p-0">
      <PageHeader
        contextLine={userName ? `${ROLE_LABELS[role]} · ${userName}` : ROLE_LABELS[role]}
        title="Cases"
        titleId={CASES_HEADING_ID}
        action={
          role === Role.LoanOfficer ? (
            <Button asChild variant="accent">
              <Link href="/applications/new">New application</Link>
            </Button>
          ) : null
        }
      />

      {/* A page after the first is a new document, so focus would start on the body: put it on the heading. */}
      {paged ? <FocusOnMount key={cursor ?? 'paged'} targetId={CASES_HEADING_ID} /> : null}

      {notice !== null ? (
        <Alert
          variant="success"
          className="flex min-h-11 items-center gap-2.5 border-0 px-3.5 py-2.5 text-[0.906rem] font-semibold leading-snug text-foreground before:inline-flex before:size-5 before:shrink-0 before:items-center before:justify-center before:rounded-full before:bg-success before:text-xs before:font-extrabold before:text-success-foreground before:[content:'✓'_/_'']"
        >
          {notice}
        </Alert>
      ) : null}

      {seesBookingExceptions(role) ? (
        <Tabs label="Case list views" tabs={LIST_TABS} activeHref={tabHref} linkComponent={Link} />
      ) : null}

      {hasRows ? <p className="text-sm text-muted-foreground">{PAGE_NOTE}</p> : null}

      <CaseListBody rows={rows} role={role} exceptions={exceptions} hasOlder={olderHref !== undefined} paged={paged} />

      <PageLinks olderHref={olderHref} newestHref={newestHref} />
    </main>
  );
}
