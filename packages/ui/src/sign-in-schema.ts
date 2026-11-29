import { type FieldError, INPUT_MESSAGES, MAX_EMAIL_LENGTH, MAX_PASSWORD_BYTES } from '@whitebank-lending-mvp/core/api';
import { z } from 'zod';

/** Used by the form in the browser and again by each console's Server Action. */
export const signInFormSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, INPUT_MESSAGES.emailRequired)
    .max(MAX_EMAIL_LENGTH, INPUT_MESSAGES.emailTooLong)
    .pipe(z.email(INPUT_MESSAGES.emailInvalid)),
  password: z
    .string()
    .min(1, INPUT_MESSAGES.passwordRequired)
    .refine((value) => new TextEncoder().encode(value).length <= MAX_PASSWORD_BYTES, {
      message: INPUT_MESSAGES.passwordTooLong,
    }),
});

export type SignInFormValues = z.infer<typeof signInFormSchema>;

/** What a sign-in Server Action returns when it does not redirect. Success always redirects. */
export interface SignInFailure {
  readonly ok: false;
  /** The API's user-facing message, or a fixed one for invalid input. */
  readonly message: string;
  readonly fieldErrors: readonly FieldError[];
  /** The API's problem code, so the form can tell a wrong-console refusal from other failures. */
  readonly code?: string;
  /** Only on TOO_MANY_SIGN_IN_ATTEMPTS, and only when the API sent a usable `Retry-After`. */
  readonly retryAfterSeconds?: number;
}

/** The longest wait the form will announce, so a bad header cannot show an absurd figure. */
export const MAX_RETRY_AFTER_SECONDS = 3600;

/**
 * Reads a `Retry-After` header as a whole number of seconds, capped at 3600. Anything else (an HTTP date, a
 * decimal, a sign, zero, empty or missing) is not usable and gives `undefined`, so the form shows the message alone.
 * Zero is unusable because "Try again in 0 seconds." would contradict the refusal it explains.
 */
export function retryAfterSecondsFrom(header: string | null | undefined): number | undefined {
  if (typeof header !== 'string' || !/^\d+$/.test(header)) {
    return undefined;
  }
  const seconds = Number(header);
  return seconds === 0 ? undefined : Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
}

/** Kept as a named export for callers; the text is defined once in core. */
export const INVALID_INPUT_MESSAGE = INPUT_MESSAGES.invalidInput;

/** One entry per field, the first message winning. Issues without a field are dropped. */
export function fieldErrorsFromZod(error: z.ZodError): readonly FieldError[] {
  const byField = new Map<string, string>();
  for (const issue of error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && !byField.has(field)) {
      byField.set(field, issue.message);
    }
  }
  return [...byField].map(([field, message]) => ({ field, message }));
}
