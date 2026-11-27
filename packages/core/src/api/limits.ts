import { formatPesos } from './format';

/** Longest email address accepted (RFC 5321 path limit). */
export const MAX_EMAIL_LENGTH = 254;

/** bcrypt reads at most 72 bytes, so longer passwords are refused at the boundary. */
export const MAX_PASSWORD_BYTES = 72;

/** The longest a session may last, in minutes (staff-sign-in spec). */
export const MAX_SESSION_MINUTES = 60;

/** The most a monthly income may be, as a decimal string (loan-applications spec). */
export const MAX_MONTHLY_INCOME = '10000000.00';

/** Money as a decimal string: up to 13 digits and at most two decimal places. */
export const AMOUNT_PATTERN = /^\d{1,13}(\.\d{1,2})?$/;

/** A whole number of digits, for the tenor typed into a form. */
export const WHOLE_NUMBER_PATTERN = /^\d+$/;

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

  // Application capture (AIM-2). Limits come from the stored product version, so these take them as arguments.
  applicantRequired: 'Choose an applicant.',
  applicantUnknown: 'Choose one of the listed applicants.',
  amountRequired: 'Enter the loan amount.',
  amountInvalid: 'Enter the amount in pesos with at most two decimal places.',
  amountOutOfRange: (min: string, max: string): string =>
    `Amount must be between ${formatPesos(min)} and ${formatPesos(max)}.`,
  tenorRequired: 'Enter the tenor in months.',
  tenorInvalid: 'Enter the tenor as a whole number of months.',
  tenorOutOfRange: (min: number, max: number): string => `Tenor must be ${min} to ${max} months.`,
  declaredIncomeRequired: 'Enter declared monthly income.',
  verifiedIncomeRequired: 'Enter verified monthly income.',
  incomeInvalid: `Enter monthly income above zero, up to ${formatPesos(MAX_MONTHLY_INCOME)}, with at most two decimal places.`,
  consentsRequired: 'All three consents are required before submitting.',
  idempotencyKeyRequired: 'Send an Idempotency-Key header holding a UUID.',
  idempotencyKeyInvalid: 'The Idempotency-Key must be a UUID.',
  idInvalid: 'The id must be a UUID.',
} as const;
