import { cookies } from 'next/headers';

export const SESSION_COOKIE_NAME = 'wb_backoffice_session';

export interface SessionCookieOptions {
  readonly httpOnly: true;
  readonly sameSite: 'lax';
  readonly path: '/';
  /** Seconds until the session expires; never negative. */
  readonly maxAge: number;
  readonly secure: boolean;
}

type CookieEnv = Readonly<Record<string, string | undefined>>;

/**
 * The token is HttpOnly so page scripts cannot read it. Secure is on only when the
 * deployment serves HTTPS (COOKIE_SECURE=true); plain-HTTP local runs would drop it otherwise.
 */
export function sessionCookieOptions(
  expiresAt: string,
  now: Date = new Date(),
  env: CookieEnv = process.env,
): SessionCookieOptions {
  const secondsLeft = Math.floor((new Date(expiresAt).getTime() - now.getTime()) / 1000);
  return {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: Math.max(0, secondsLeft),
    secure: env.COOKIE_SECURE === 'true',
  };
}

/** The session token, or undefined when this browser has none. */
export async function readSessionToken(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(SESSION_COOKIE_NAME)?.value;
}

/** Server Actions and route handlers only: Server Components cannot set cookies. */
export async function writeSessionCookie(session: { readonly accessToken: string; readonly expiresAt: string }): Promise<void> {
  const store = await cookies();
  store.set(SESSION_COOKIE_NAME, session.accessToken, sessionCookieOptions(session.expiresAt));
}

/** Server Actions and route handlers only. */
export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE_NAME);
}
