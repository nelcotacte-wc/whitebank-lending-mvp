import { ApplicationListView } from '@whitebank-lending-mvp/core/api';
import { ApiProblem, getConsoleHome, listApplications, listBookingExceptions } from '@/lib/api-client';
import { loadOrProblem } from '@/lib/load-or-problem';
import { BOOKING_EXCEPTIONS_HREF, CaseListView, seesBookingExceptions } from './case-list-view';
import { problemView } from '../problem-view';
import { listNoticeFor } from './list-notice';

interface CasesPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

/**
 * The API decides which cases this role may list; the page only shows them. `?view=booking-exceptions` chooses the
 * "Booking exceptions" tab, which only loan operations and the supervisor have; any other role gets the plain list.
 * `?notice=returned` shows the return notice; any other value shows nothing and is never echoed.
 */
export default async function CasesPage({ searchParams }: CasesPageProps = {}) {
  const query = searchParams ? await searchParams : {};
  const wantsExceptions = query.view === ApplicationListView.BookingExceptions;

  const result = await loadOrProblem(async () => {
    if (!wantsExceptions) {
      const [cases, home] = await Promise.all([listApplications(), getConsoleHome()]);
      return { cases, home, exceptions: undefined };
    }
    const home = await getConsoleHome();
    if (seesBookingExceptions(home.user.role)) {
      return { cases: [], home, exceptions: await listBookingExceptions() };
    }
    return { cases: await listApplications(), home, exceptions: undefined };
  });
  if (result instanceof ApiProblem) {
    return problemView(result, wantsExceptions ? BOOKING_EXCEPTIONS_HREF : '/cases');
  }
  return (
    <CaseListView
      cases={result.cases}
      role={result.home.user.role}
      exceptions={result.exceptions}
      notice={listNoticeFor(query.notice)}
    />
  );
}
