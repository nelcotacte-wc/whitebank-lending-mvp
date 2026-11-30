import { isSessionEndReason } from '@whitebank-lending-mvp/ui';
import { redirect, RedirectType } from 'next/navigation';
import { clearSessionCookie } from '@/lib/session-cookie';

/**
 * Server Components cannot delete cookies, so a page that finds the session over
 * redirects here. Only the two known reasons are passed on; the sign-in page maps
 * them to fixed text and never renders the query string.
 */
export async function GET(request: Request): Promise<never> {
  const reason = new URL(request.url).searchParams.get('reason');
  await clearSessionCookie();
  redirect(isSessionEndReason(reason) ? `/sign-in?reason=${reason}` : '/sign-in', RedirectType.replace);
}
