import { BOOKING_MESSAGES, createValidationPipe, ValidationFailedError } from '@whitebank-lending-mvp/core';
import { SubmitBookingDto } from './submit-booking.dto';

function validate(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: SubmitBookingDto });
}

async function fieldErrorsOf(body: unknown): Promise<{ field: string; message: string }[]> {
  try {
    await validate(body);
  } catch (error) {
    if (error instanceof ValidationFailedError) {
      return [...error.fieldErrors];
    }
    throw error;
  }
  return [];
}

describe('SubmitBookingDto (loan-booking spec)', () => {
  it('accepts a version and a destination of 10 to 16 digits', async () => {
    await expect(validate({ version: 4, destinationAccount: '100200300401' })).resolves.toMatchObject({ version: 4, destinationAccount: '100200300401' });
  });

  it.each(['1002003004', '1002003004010000', '0000012345678'])('accepts the destination %s (the limits and leading zeros)', async (destinationAccount) => {
    await expect(fieldErrorsOf({ version: 4, destinationAccount })).resolves.toEqual([]);
  });

  it.each([
    ['9 digits', '100200300'],
    ['17 digits', '10020030040100000'],
    ['letters', '10020030040A'],
    ['separators', '1002-0030-0401'],
    ['an empty string', ''],
    ['spaces around digits', ' 100200300401 '],
    ['a trailing newline', '100200300401\n'],
    ['a missing value', undefined],
    ['null', null],
    ['a JSON number', 100200300401],
    ['an array holding the digits', ['100200300401']],
  ])('refuses a destination of %s with the field error and does not echo it', async (_label, destinationAccount) => {
    await expect(fieldErrorsOf({ version: 4, destinationAccount })).resolves.toEqual([
      { field: 'destinationAccount', message: BOOKING_MESSAGES.destinationAccountInvalid },
    ]);
  });

  it.each([[undefined], [0], [1.5], ['4']])('refuses version %p', async (version) => {
    const errors = await fieldErrorsOf({ version, destinationAccount: '100200300401' });

    expect(errors.map((error) => error.field)).toEqual(['version']);
  });

  it('reports both fields when both are wrong', async () => {
    const errors = await fieldErrorsOf({ version: 0, destinationAccount: '1' });

    expect(errors.map((error) => error.field).sort()).toEqual(['destinationAccount', 'version']);
  });

  it('refuses unknown fields', async () => {
    const errors = await fieldErrorsOf({ version: 4, destinationAccount: '100200300401', bookingKey: 'x' });

    expect(errors.map((error) => error.field)).toEqual(['bookingKey']);
  });
});
