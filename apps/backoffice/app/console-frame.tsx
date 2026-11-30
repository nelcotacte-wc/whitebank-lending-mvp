import { HTTP_STATUS, ROLE_LABELS } from '@whitebank-lending-mvp/core/api';
import { NotAllowedView, ReloadErrorView, sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { ApiProblem } from '@/lib/api-client';
import { loadConsoleHome } from '@/lib/console-home';
import { signOutAction } from './(console)/actions';
import { FrameShell } from './frame-shell';

/** Only same-console paths are links; anything else is dropped. */
function isConsolePath(href: string): boolean {
  return href.startsWith('/') && !href.startsWith('//') && !href.includes('\\');
}

/**
 * Reads the session once and draws the shell around the page. A failed read is answered here, without the
 * shell (design D10). The frame is not an access boundary: the page still runs and the API authorises each call, so
 * only data this session may already see can reach the browser. The API decides; the frame only reflects it.
 */
export async function ConsoleFrame({ children }: { readonly children: ReactNode }) {
  const result = await loadConsoleHome();
  if (!(result instanceof ApiProblem)) {
    const links = result.available.filter((item) => isConsolePath(item.href)).map(({ label, href }) => ({ label, href }));
    return (
      <FrameShell links={links} user={{ name: result.user.displayName, role: ROLE_LABELS[result.user.role] }} signOut={signOutAction}>
        {children}
      </FrameShell>
    );
  }
  if (result.status === HTTP_STATUS.Unauthorized) {
    redirect(`/session/end?reason=${sessionEndReasonFor(result.code)}`);
  }
  if (result.status === HTTP_STATUS.Forbidden) {
    return <NotAllowedView detail={result.detail} />;
  }
  return (
    <ReloadErrorView detail={result.detail} requestId={result.requestId} secondaryAction={{ href: '/cases', label: 'Back to cases' }} />
  );
}
