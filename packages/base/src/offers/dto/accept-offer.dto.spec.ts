import { createValidationPipe, ValidationFailedError } from '@whitebank-lending-mvp/core';
import { AcceptOfferDto } from './accept-offer.dto';

function validate(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: AcceptOfferDto });
}

async function fieldErrorsOf(body: unknown): Promise<unknown> {
  try {
    await validate(body);
  } catch (error) {
    if (error instanceof ValidationFailedError) {
      return error.fieldErrors;
    }
    throw error;
  }
  return [];
}

describe('AcceptOfferDto (loan-offer spec: Acceptance needs the borrower\'s confirmation)', () => {
  it('accepts a version and borrowerAccepted true', async () => {
    await expect(validate({ version: 3, borrowerAccepted: true })).resolves.toMatchObject({ version: 3, borrowerAccepted: true });
  });

  it.each([[false], [undefined], ['true'], [1], [null]])(
    'refuses borrowerAccepted %p with the field error "Confirm that the borrower accepted the offer."',
    async (value) => {
      await expect(fieldErrorsOf({ version: 3, borrowerAccepted: value })).resolves.toEqual([
        { field: 'borrowerAccepted', message: 'Confirm that the borrower accepted the offer.' },
      ]);
    },
  );

  it.each([[undefined], [0], [1.5], ['3']])('refuses version %p', async (version) => {
    const errors = (await fieldErrorsOf({ version, borrowerAccepted: true })) as { field: string }[];

    expect(errors.map((error) => error.field)).toEqual(['version']);
  });

  it('refuses unknown fields', async () => {
    const errors = (await fieldErrorsOf({ version: 3, borrowerAccepted: true, amount: '1.00' })) as { field: string }[];

    expect(errors.map((error) => error.field)).toEqual(['amount']);
  });
});
