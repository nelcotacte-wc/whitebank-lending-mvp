import { createValidationPipe, ValidationFailedError } from '@whitebank-lending-mvp/core';
import { SubmitBookingDto } from './submit-booking.dto';

function validate(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: SubmitBookingDto });
}

async function fieldsRefused(body: unknown): Promise<string[]> {
  try {
    await validate(body);
  } catch (error) {
    if (error instanceof ValidationFailedError) {
      return error.fieldErrors.map((fieldError) => fieldError.field);
    }
    throw error;
  }
  return [];
}

describe('SubmitBookingDto (loan-booking spec)', () => {
  it('accepts a version and a destination, leaving the destination rule to the service', async () => {
    await expect(validate({ version: 4, destinationAccount: '100200300401' })).resolves.toMatchObject({ version: 4, destinationAccount: '100200300401' });
    await expect(validate({ version: 4, destinationAccount: '100200300' })).resolves.toMatchObject({ version: 4 });
  });

  it.each([[undefined], [0], [1.5], ['4']])('refuses version %p', async (version) => {
    await expect(fieldsRefused({ version, destinationAccount: '100200300401' })).resolves.toEqual(['version']);
  });

  it('refuses unknown fields', async () => {
    await expect(fieldsRefused({ version: 4, destinationAccount: '100200300401', bookingKey: 'x' })).resolves.toEqual(['bookingKey']);
  });
});
