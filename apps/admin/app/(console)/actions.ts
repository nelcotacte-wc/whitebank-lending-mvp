'use server';

import { HTTP_STATUS } from '@whitebank-lending-mvp/core/api';
import { sessionEndReasonFor } from '@whitebank-lending-mvp/ui';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { ApiProblem, setSimulatedServiceMode } from '@/lib/api-client';
import { clearSessionCookie } from '@/lib/session-cookie';
import { MODE_NOT_CHANGED, setSimulatedServiceModeInputSchema, type SimulatedServiceActionResult } from './simulated-service-text';

/** The token cannot be revoked server-side (design D1); signing out deletes this browser's cookie. */
export async function signOutAction(): Promise<void> {
  await clearSessionCookie();
  redirect('/sign-in');
}

/** What the API said, worded for the person: the change was not made, why, and what to do. */
function problemSentence(error: ApiProblem): string {
  const reasons = error.status === HTTP_STATUS.UnprocessableEntity ? error.fieldErrors.map(({ message }) => message) : [];
  const detail = reasons.length > 0 ? reasons.join(' ') : error.detail;
  const requestId = error.requestId ? ` (Request id: ${error.requestId})` : '';
  return `The change was not made. ${detail}${requestId}`;
}

/**
 * Switches one simulated service to a mode. Server Actions are public endpoints, so the input is parsed again here;
 * the API decides whether the service offers the mode. A success revalidates the page, which then shows the new mode.
 * A 401 ends the session; an answer from the API comes back as a sentence for the service's card, and nothing changed.
 * Anything that is not an API answer is rethrown to the error boundary rather than reported as a refusal.
 */
export async function setSimulatedServiceModeAction(service: unknown, mode: unknown): Promise<SimulatedServiceActionResult> {
  const input = setSimulatedServiceModeInputSchema.safeParse({ service, mode });
  if (!input.success) {
    return { problem: MODE_NOT_CHANGED };
  }
  try {
    await setSimulatedServiceMode(input.data.service, input.data.mode);
  } catch (error) {
    if (!(error instanceof ApiProblem)) {
      throw error;
    }
    if (error.status === HTTP_STATUS.Unauthorized) {
      redirect(`/session/end?reason=${sessionEndReasonFor(error.code)}`);
    }
    return { problem: problemSentence(error) };
  }
  revalidatePath('/');
  return { problem: null };
}
