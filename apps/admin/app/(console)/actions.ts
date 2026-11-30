'use server';

import { redirect, RedirectType } from 'next/navigation';
import { clearSessionCookie } from '@/lib/session-cookie';

/** The token cannot be revoked server-side (design D1); signing out deletes this browser's cookie. */
export async function signOutAction(): Promise<void> {
  await clearSessionCookie();
  redirect('/sign-in', RedirectType.replace);
}
