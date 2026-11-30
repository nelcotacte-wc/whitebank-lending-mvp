import { HTTP_STATUS, ROLE_LABELS } from '@whitebank-lending-mvp/core/api';
import { NotAllowedView, ReloadErrorView, sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ApiProblem } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import { signOutAction } from './(console)/actions';
import { ConsoleShell } from './console-shell';

/**
 * Reads the session once and draws the shell around the page. When the read fails the shell is not drawn and none of
 * the page's data is shown: a 401 ends the session, a 403 says the role is not allowed, anything else offers a reload.
 * A non-API error is a bug and is rethrown to `app/error.tsx`.
 */
export async function ConsoleFrame({ children }: { readonly children: ReactNode }) {
  const result = await loadConsoleHome();
  if (!(result instanceof ApiProblem)) {
    return (
      <ConsoleShell user={{ name: result.user.displayName, role: ROLE_LABELS[result.user.role] }} signOut={signOutAction}>
        {children}
      </ConsoleShell>
    );
  }
  if (result.status === HTTP_STATUS.Unauthorized) {
    redirect(`/session/end?reason=${sessionEndReasonFor(result.code)}`);
  }
  if (result.status === HTTP_STATUS.Forbidden) {
    return <NotAllowedView detail={result.detail} />;
  }
  return <ReloadErrorView detail={result.detail} requestId={result.requestId} />;
}
