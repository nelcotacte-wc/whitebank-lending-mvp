import { BOOKING_MESSAGES, createValidationPipe, PAGINATION_MESSAGES, ValidationFailedError } from '@whitebank-lending-mvp/core';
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

  describe('limit and cursor (AIM-34)', () => {
    const CASE_ID = 'a1000000-0000-4000-8000-000000000999';

    it('turns a limit from 1 to 100 into a number', async () => {
      await expect(validate({ limit: '20' })).resolves.toMatchObject({ limit: 20 });
      await expect(validate({ limit: '1' })).resolves.toMatchObject({ limit: 1 });
      await expect(validate({ limit: '100' })).resolves.toMatchObject({ limit: 100 });
    });

    it.each(['0', '101', 'many', '', '1.5', '-3', '0x14', '1e1', ' 20 ', '+20', '2_0'])('refuses the limit "%s" with the limit message', async (limit) => {
      await expect(fieldErrorsOf({ limit })).resolves.toEqual([{ field: 'limit', message: PAGINATION_MESSAGES.limitInvalid }]);
    });

    it('refuses a repeated limit parameter', async () => {
      await expect(fieldErrorsOf({ limit: ['5', '6'] })).resolves.toEqual([{ field: 'limit', message: PAGINATION_MESSAGES.limitInvalid }]);
    });

    it('accepts a case id as the cursor', async () => {
      await expect(validate({ cursor: CASE_ID, limit: '20' })).resolves.toMatchObject({ cursor: CASE_ID, limit: 20 });
    });

    it.each(['not-an-id', '', '12345', `${CASE_ID}x`])('refuses the cursor "%s"', async (cursor) => {
      await expect(fieldErrorsOf({ cursor })).resolves.toEqual([{ field: 'cursor', message: PAGINATION_MESSAGES.cursorInvalid }]);
    });

    it('refuses two cursor parameters', async () => {
      await expect(fieldErrorsOf({ cursor: [CASE_ID, CASE_ID] })).resolves.toEqual([{ field: 'cursor', message: PAGINATION_MESSAGES.cursorInvalid }]);
    });

    it('names every refused field', async () => {
      const errors = await fieldErrorsOf({ limit: '0', cursor: 'x', view: 'nope' });

      expect(errors.map((error) => error.field).sort()).toEqual(['cursor', 'limit', 'view']);
    });
  });
});
