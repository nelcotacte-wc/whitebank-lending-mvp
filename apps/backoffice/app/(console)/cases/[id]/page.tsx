import { HTTP_STATUS } from '@whitebank-lending-mvp/core/api';
import { Alert, caseTabFromParam, LINK_CLASS } from '@whitebank-lending-mvp/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ApiProblem, getApplication, getDecisionReplay } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import { loadOrProblem } from '@/lib/load-or-problem';
import { problemView } from '../../problem-view';
import { CaseDetailView } from './case-detail-view';
import { currentFigures } from './current-decision';
import { ReplayResult } from './replay-result';

interface CasePageProps {
  readonly params: Promise<{ readonly id: string }>;
  readonly searchParams: Promise<Readonly<Record<string, string | string[] | undefined>>>;
}

/** The API decides whether this role may open the case; the page only shows what it is given. */
export default async function CasePage({ params, searchParams }: CasePageProps) {
  const { id } = await params;
  const query = await searchParams;
  const application = await loadOrProblem(() => getApplication(id));
  if (application instanceof ApiProblem) {
    return problemView(application, `/cases/${encodeURIComponent(id)}`, { caseRoute: true });
  }

  // `?replay=1` with no tab is the older replay address: it opens the Decision record tab (design D7).
  const tab = query.tab === undefined && query.replay === '1' ? 'record' : caseTabFromParam(query.tab);

  let replay: ReactNode = null;
  if (tab === 'record' && query.replay === '1') {
    const outcome = await loadOrProblem(() => getDecisionReplay(id));
    if (outcome instanceof ApiProblem) {
      // A refused session still ends; any other failure is shown on the Decision record tab, not instead of the case.
      if (outcome.status === HTTP_STATUS.Unauthorized) {
        return problemView(outcome, `/cases/${encodeURIComponent(id)}`);
      }
      replay = (
        <Alert variant="destructive">
          <p>
            {outcome.detail}
            {outcome.requestId ? ` Request id: ${outcome.requestId}` : ''} The decision record is unchanged.
          </p>
          <Link href="?tab=record&replay=1" className={LINK_CLASS}>
            Run the replay check again
          </Link>
        </Alert>
      );
    } else {
      // The replay re-runs the current decision (the re-check, once there is one), so it is read against that record's reasons.
      replay = <ReplayResult result={outcome} storedReasons={currentFigures(application).reasons} />;
    }
  }

  // One key per rendered page: a double submit or a retry after a network error of a recommendation, a decision,
  // an acceptance or a booking step sends the same key. A success re-renders the page with a new one.
  const idempotencyKey = crypto.randomUUID();
  // The frame has already read the session (loadConsoleHome shares that one read); the role only names the Next step eyebrow, so a failed read leaves it out.
  const home = tab === 'overview' ? await loadConsoleHome() : null;
  const viewerRole = home === null || home instanceof ApiProblem ? undefined : home.user.role;
  return (
    <CaseDetailView application={application} tab={tab} replay={replay} idempotencyKey={idempotencyKey} viewerRole={viewerRole} />
  );
}
