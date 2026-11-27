import { ProblemCode } from '@whitebank-lending-mvp/core/api';

/** Why a console sent the user back to sign-in. Carried in /sign-in?reason=... */
export const SessionEndReason = {
  Expired: 'expired',
  Ended: 'ended',
} as const;
export type SessionEndReason = (typeof SessionEndReason)[keyof typeof SessionEndReason];

/** The only texts the sign-in page may show for a reason. Query text is never rendered. */
export const SESSION_END_MESSAGES: Readonly<Record<SessionEndReason, string>> = {
  expired: 'Your session expired. Sign in again.',
  ended: 'Your session ended. Sign in again.',
};

export function isSessionEndReason(value: unknown): value is SessionEndReason {
  return typeof value === 'string' && Object.hasOwn(SESSION_END_MESSAGES, value);
}

/** The message for a known reason; anything else (missing, repeated, unknown) gives none. */
export function sessionEndMessage(reason: unknown): string | undefined {
  return isSessionEndReason(reason) ? SESSION_END_MESSAGES[reason] : undefined;
}

/** Maps the code of a 401 problem to the reason the user is told. */
export function sessionEndReasonFor(code: ProblemCode): SessionEndReason {
  return code === ProblemCode.SessionExpired ? SessionEndReason.Expired : SessionEndReason.Ended;
}
