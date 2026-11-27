import { type NextRequest, NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/session-cookie';

/**
 * Convenience only: sends a browser with no session cookie to the sign-in page.
 * Every page still asks the API, which is the only thing that decides access.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE_NAME)) {
    return NextResponse.next();
  }
  return NextResponse.redirect(new URL('/sign-in', request.url));
}

export const config = {
  // Everything except the sign-in page, the session-end handler and Next.js static assets.
  matcher: ['/((?!sign-in|session/end|_next/static|_next/image|favicon.ico).*)'],
};
