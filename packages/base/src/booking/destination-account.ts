import { BOOKING_MESSAGES, ValidationFailedError } from '@whitebank-lending-mvp/core';

/** A synthetic settlement account: 10 to 16 digits and nothing else (database CHECK on bookings). */
export const DESTINATION_ACCOUNT_PATTERN = /^[0-9]{10,16}$/;

export const DESTINATION_ACCOUNT_FIELD = 'destinationAccount';

/** True for a string of 10 to 16 digits. A number, a missing value or anything with a separator is not. */
export function isValidDestinationAccount(value: unknown): value is string {
  return typeof value === 'string' && DESTINATION_ACCOUNT_PATTERN.test(value);
}

/**
 * Refuses a destination that is not 10 to 16 digits, before anything is stored (design D3 step 3).
 * The value is not echoed back: it is an account number.
 *
 * @throws ValidationFailedError (422) with a field error for "destinationAccount".
 */
export function assertValidDestinationAccount(value: unknown): asserts value is string {
  if (!isValidDestinationAccount(value)) {
    throw new ValidationFailedError([{ field: DESTINATION_ACCOUNT_FIELD, message: BOOKING_MESSAGES.destinationAccountInvalid }]);
  }
}
