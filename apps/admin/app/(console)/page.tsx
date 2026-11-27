import { ErrorView, LandingView, NotAllowedView, sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { type ConsoleHome, HTTP_STATUS } from '@whitebank-lending-mvp/core/api';
import { redirect } from 'next/navigation';
import { ApiProblem, getConsoleHome } from '@/lib/api-client';
import { signOutAction } from './actions';

async function loadHome(): Promise<ConsoleHome | ApiProblem> {
  try {
    return await getConsoleHome();
  } catch (error) {
    if (error instanceof ApiProblem) {
      return error;
    }
    throw error;
  }
}

/** The API decides what this user may see; the page only reflects the answer. */
export default async function LandingPage() {
  const result = await loadHome();
  if (!(result instanceof ApiProblem)) {
    return <LandingView home={result} signOutAction={signOutAction} />;
  }
  if (result.status === HTTP_STATUS.Unauthorized) {
    redirect(`/session/end?reason=${sessionEndReasonFor(result.code)}`);
  }
  if (result.status === HTTP_STATUS.Forbidden) {
    return <NotAllowedView detail={result.detail} />;
  }
  return <ErrorView detail={result.detail} requestId={result.requestId} />;
}
