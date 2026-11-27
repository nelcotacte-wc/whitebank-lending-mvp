/** Longest email address accepted (RFC 5321 path limit). */
export const MAX_EMAIL_LENGTH = 254;

/** bcrypt reads at most 72 bytes, so longer passwords are refused at the boundary. */
export const MAX_PASSWORD_BYTES = 72;

/** The longest a session may last, in minutes (staff-sign-in spec). */
export const MAX_SESSION_MINUTES = 60;

/** Messages the API and the consoles show for the same input problem, defined once. */
export const INPUT_MESSAGES = {
  emailRequired: 'Enter your email.',
  emailInvalid: 'Enter a valid email address.',
  emailTooLong: `Use at most ${MAX_EMAIL_LENGTH} characters.`,
  passwordRequired: 'Enter your password.',
  passwordTooLong: `Use at most ${MAX_PASSWORD_BYTES} bytes.`,
  consoleInvalid: 'Choose the staff console or the admin console.',
  invalidInput: 'Some fields are invalid. Correct them and try again.',
  fieldNotAccepted: 'This field is not accepted.',
  /** Neutral on purpose: either the per-account or the per-address limit can trigger it. */
  tooManySignInAttempts: 'Too many sign-in attempts. Wait before trying again.',
} as const;
