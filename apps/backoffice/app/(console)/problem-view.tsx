import { HTTP_STATUS } from '@whitebank-lending-mvp/core/api';
import { ErrorView, NotAllowedView, sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import type { ApiProblem } from '@/lib/api-client';

const CASES_HREF = '/cases';

/**
 * How a page reflects an API refusal: 401 ends the session, 403 is "not allowed" with a way back to the cases,
 * 404 on the case route is "Case not found", anything else is the error view.
 */
export function problemView(problem: ApiProblem, retryHref: string, options: { readonly caseRoute?: boolean } = {}): ReactElement {
  if (problem.status === HTTP_STATUS.Unauthorized) {
    redirect(`/session/end?reason=${sessionEndReasonFor(problem.code)}`);
  }
  if (problem.status === HTTP_STATUS.Forbidden) {
    return <NotAllowedView detail={problem.detail} backHref={CASES_HREF} backLabel="Back to cases" />;
  }
  if (problem.status === HTTP_STATUS.NotFound && options.caseRoute === true) {
    // A case address that does not exist: say so, and lead back to the list rather than offer a retry that cannot help.
    return (
      <ErrorView
        title="Case not found"
        detail={problem.detail}
        requestId={problem.requestId}
        action={{ href: CASES_HREF, label: 'Back to cases' }}
      />
    );
  }
  return (
    <ErrorView
      detail={problem.detail}
      requestId={problem.requestId}
      retryHref={retryHref}
      secondaryAction={{ href: CASES_HREF, label: 'Back to cases' }}
    />
  );
}
