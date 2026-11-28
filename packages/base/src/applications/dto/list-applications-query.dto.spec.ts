import { BOOKING_MESSAGES, createValidationPipe, ValidationFailedError } from '@whitebank-lending-mvp/core';
import { ListApplicationsQueryDto } from './list-applications-query.dto';

function validate(query: unknown): Promise<unknown> {
  return createValidationPipe().transform(query, { type: 'query', metatype: ListApplicationsQueryDto });
}

async function fieldErrorsOf(query: unknown): Promise<{ field: string; message: string }[]> {
  try {
    await validate(query);
  } catch (error) {
    if (error instanceof ValidationFailedError) {
      return [...error.fieldErrors];
    }
    throw error;
  }
  return [];
}

describe('ListApplicationsQueryDto (api-errors: query parameters are validated)', () => {
  it('accepts no query: the role\'s plain case list', async () => {
    await expect(fieldErrorsOf({})).resolves.toEqual([]);
  });

  it('accepts view=booking-exceptions', async () => {
    await expect(validate({ view: 'booking-exceptions' })).resolves.toMatchObject({ view: 'booking-exceptions' });
  });

  it.each(['unknown', '', 'Booking-Exceptions', 'booked'])('refuses the view "%s" with the view message', async (view) => {
    await expect(fieldErrorsOf({ view })).resolves.toEqual([{ field: 'view', message: BOOKING_MESSAGES.listViewInvalid }]);
  });

  it('refuses a repeated view parameter', async () => {
    const errors = await fieldErrorsOf({ view: ['booking-exceptions', 'booking-exceptions'] });

    expect(errors).toEqual([{ field: 'view', message: BOOKING_MESSAGES.listViewInvalid }]);
  });

  it('refuses a query parameter the list does not accept', async () => {
    const errors = await fieldErrorsOf({ status: 'BOOKED' });

    expect(errors.map((error) => error.field)).toEqual(['status']);
  });
});
