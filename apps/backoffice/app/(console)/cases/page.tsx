import { APPLICATION_LIST_VIEWS } from '@whitebank-lending-mvp/core/api';
import { ApiProblem, getConsoleHome, listApplications, listBookingExceptions } from '@/lib/api-client';
import { loadOrProblem } from '@/lib/load-or-problem';
import { CaseListView, seesBookingExceptions } from './case-list-view';
import { problemView } from '../problem-view';

interface CasesPageProps {
  readonly searchParams?: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

const [BOOKING_EXCEPTIONS_VIEW] = APPLICATION_LIST_VIEWS;

/**
 * The API decides which cases this role may list; the page only shows them. `?view=booking-exceptions` chooses the
 * "Booking exceptions" tab, which only loan operations and the supervisor have; any other role gets the plain list.
 */
export default async function CasesPage({ searchParams }: CasesPageProps = {}) {
  const query = searchParams ? await searchParams : {};
  const wantsExceptions = query.view === BOOKING_EXCEPTIONS_VIEW;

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
    return problemView(result, wantsExceptions ? `/cases?view=${BOOKING_EXCEPTIONS_VIEW}` : '/cases');
  }
  return <CaseListView cases={result.cases} role={result.home.user.role} exceptions={result.exceptions} />;
}
