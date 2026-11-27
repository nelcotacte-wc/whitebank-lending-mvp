import { HTTP_STATUS } from '@whitebank-lending-mvp/core/api';
import { ErrorView, NotAllowedView, sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import type { ReactElement } from 'react';
import type { ApiProblem } from '@/lib/api-client';

/** How a case page reflects an API refusal: 401 ends the session, 403 is "not allowed", anything else is the error view. */
export function problemView(problem: ApiProblem, retryHref: string): ReactElement {
  if (problem.status === HTTP_STATUS.Unauthorized) {
    redirect(`/session/end?reason=${sessionEndReasonFor(problem.code)}`);
  }
  if (problem.status === HTTP_STATUS.Forbidden) {
    return <NotAllowedView detail={problem.detail} />;
  }
  return <ErrorView detail={problem.detail} requestId={problem.requestId} retryHref={retryHref} />;
}

/** The classes of an in-text link, the same as the landing page's. */
export const LINK_CLASS =
  'inline-flex min-h-touch min-w-0 items-center break-words font-medium text-primary underline underline-offset-4 hover:no-underline focus-visible:rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2';
