import { ApplicationListView, HTTP_STATUS } from '@whitebank-lending-mvp/core/api';
import { ErrorView } from '@whitebank-lending-mvp/ui';
import { ApiProblem, listApplicationsPage } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import { loadOrProblem } from '@/lib/load-or-problem';
import { BOOKING_EXCEPTIONS_HREF, CASE_LIST_PAGE_SIZE, CaseListView, seesBookingExceptions } from './case-list-view';
import { problemView } from '../problem-view';
import { listNoticeFor } from './list-notice';

interface CasesPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

/** The cached home read returns the API's refusal; the page's `loadOrProblem` expects it thrown, as before. */
async function homeOrThrow() {
  const home = await loadConsoleHome();
  if (home instanceof ApiProblem) throw home;
  return home;
}

const CURSOR_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The page of cases a `?cursor=` address names is gone, unusable or malformed. Nothing is echoed from the address. */
function PageUnavailable({ newestHref }: { readonly newestHref: string }) {
  return (
    <ErrorView
      title="Page not available"
      detail="That page of cases is not available. Cases may have changed since you opened the list. Go back to the newest cases and page from there."
      action={{ href: newestHref, label: 'Back to newest' }}
    />
  );
}

/**
 * The API decides which cases this role may list; the page only shows them. `?view=booking-exceptions` chooses the
 * "Booking exceptions" tab, which only loan operations and the supervisor have; any other role gets the plain list.
 * `?notice=returned` shows the return notice; any other value shows nothing and is never echoed. The list is read 20 a
 * page: `?cursor=<case id>` asks for the page after that case, and a cursor the API refuses is "that page is not available".
 */
export default async function CasesPage({ searchParams }: CasesPageProps = {}) {
  const query = searchParams ? await searchParams : {};
  const wantsExceptions = query.view === ApplicationListView.BookingExceptions;
  const newestHref = wantsExceptions ? BOOKING_EXCEPTIONS_HREF : '/cases';
  const rawCursor = query.cursor;
  if (rawCursor !== undefined && !(typeof rawCursor === 'string' && CURSOR_SHAPE.test(rawCursor))) {
    return <PageUnavailable newestHref={newestHref} />;
  }
  const cursor = rawCursor;
  const paging = { limit: CASE_LIST_PAGE_SIZE, ...(cursor !== undefined ? { cursor } : {}) };

  const result = await loadOrProblem(async () => {
    if (!wantsExceptions) {
      const [page, home] = await Promise.all([listApplicationsPage(paging), homeOrThrow()]);
      return { cases: page.items, next: page.next, home, exceptions: undefined };
    }
    const home = await homeOrThrow();
    if (seesBookingExceptions(home.user.role)) {
      const page = await listApplicationsPage({ ...paging, view: ApplicationListView.BookingExceptions });
      return { cases: [], next: page.next, home, exceptions: page.items };
    }
    const page = await listApplicationsPage(paging);
    return { cases: page.items, next: page.next, home, exceptions: undefined };
  });
  if (result instanceof ApiProblem) {
    if (cursor !== undefined && result.status === HTTP_STATUS.UnprocessableEntity) {
      return <PageUnavailable newestHref={newestHref} />;
    }
    return problemView(result, newestHref);
  }
  return (
    <CaseListView
      cases={result.cases}
      role={result.home.user.role}
      exceptions={result.exceptions}
      nextCursor={result.next}
      paged={cursor !== undefined}
      cursor={cursor}
      notice={listNoticeFor(query.notice)}
      userName={result.home.user.displayName}
    />
  );
}
