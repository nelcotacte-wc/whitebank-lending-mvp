'use server';

import { fieldErrorsFromZod, INVALID_INPUT_MESSAGE, type SignInFailure, signInFormSchema } from '@whitebank-lending-mvp/ui';
import { redirect } from 'next/navigation';
import { ApiProblem, signIn } from '@/lib/api-client';
import { writeSessionCookie } from '@/lib/session-cookie';

/**
 * Server Actions are public endpoints, so the input is validated again here.
 * On success the cookie is set and the user is redirected to the landing page;
 * only a failure is ever returned. The browser receives `undefined` for the redirect.
 */
export async function signInAction(values: unknown): Promise<SignInFailure | undefined> {
  const parsed = signInFormSchema.safeParse(values);
  if (!parsed.success) {
    return { ok: false, message: INVALID_INPUT_MESSAGE, fieldErrors: fieldErrorsFromZod(parsed.error) };
  }

  let session;
  try {
    session = await signIn(parsed.data);
  } catch (error) {
    if (error instanceof ApiProblem) {
      return { ok: false, message: error.detail, fieldErrors: error.fieldErrors };
    }
    throw error;
  }

  await writeSessionCookie(session);
  redirect('/');
}
