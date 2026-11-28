import {
  ApplicationStatus,
  BOOKING_MESSAGES,
  type BookingActionResult,
  HTTP_STATUS,
  ProblemCode,
  REVIEW_MESSAGES,
} from '@whitebank-lending-mvp/core/api';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type * as ApiClient from '@/lib/api-client';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return { RedirectSignal, redirect: vi.fn((url: string) => { throw new RedirectSignal(url); }) };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }));
vi.mock('next/cache', () => cache);
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  submitBooking: vi.fn(),
  checkBooking: vi.fn(),
  retryBooking: vi.fn(),
  retryDisbursement: vi.fn(),
}));

import { ApiProblem, checkBooking, retryBooking, retryDisbursement, submitBooking } from '@/lib/api-client';
import { checkBookingAction, retryBookingAction, retryDisbursementAction, submitBookingAction } from './actions';
import { INITIAL_REVIEW_STATE } from './review-state';

const submit = vi.mocked(submitBooking);
const check = vi.mocked(checkBooking);
const retryBook = vi.mocked(retryBooking);
const retryPayout = vi.mocked(retryDisbursement);

const KEY = '33333333-3333-4333-8333-333333333333';
const CASE_ID = '9f000000-0000-4000-8000-000000001002';

function form(fields: Record<string, string> = {}): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries({ applicationId: CASE_ID, idempotencyKey: KEY, version: '6', ...fields })) {
    data.set(name, value);
  }
  return data;
}

function result(status: ApplicationStatus, payout?: 'completed by another request'): BookingActionResult {
  return { applicationId: CASE_ID, status, version: 7, outcome: [], ...(payout ? { payout } : {}) };
}

function problem(status: number, code: ProblemCode, detail: string, fieldErrors: { field: string; message: string }[] = []) {
  return new ApiProblem(status, code, detail, { fieldErrors });
}

beforeEach(() => {
  for (const mock of [submit, check, retryBook, retryPayout]) {
    mock.mockReset();
  }
  cache.revalidatePath.mockClear();
  nav.redirect.mockClear();
});

describe('submitBookingAction (loan-booking: "Invalid destination in the form", "Stale page on submit")', () => {
  it('sends the version, the destination and the key, then revalidates the case page', async () => {
    submit.mockResolvedValue(result(ApplicationStatus.BookingPendingCheck));

    const state = await submitBookingAction(INITIAL_REVIEW_STATE, form({ destinationAccount: ' 100200300401 ' }));

    expect(submit).toHaveBeenCalledWith(CASE_ID, { version: 6, destinationAccount: '100200300401' }, KEY);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
    expect(state).toEqual(INITIAL_REVIEW_STATE);
  });

  it.each(['12345', '12345678901234567', '1002 0030 0401', 'ABC1002003004', ''])(
    'sends nothing for the destination "%s" and names the field',
    async (destinationAccount) => {
      const state = await submitBookingAction(INITIAL_REVIEW_STATE, form({ destinationAccount }));

      expect(submit).not.toHaveBeenCalled();
      expect(state.fieldErrors).toEqual([{ field: 'destinationAccount', message: BOOKING_MESSAGES.destinationAccountInvalid }]);
    },
  );

  it('shows the API field error next to the destination', async () => {
    submit.mockRejectedValue(
      problem(HTTP_STATUS.UnprocessableEntity, ProblemCode.ValidationFailed, 'Invalid.', [
        { field: 'destinationAccount', message: BOOKING_MESSAGES.destinationAccountInvalid },
      ]),
    );

    const state = await submitBookingAction(INITIAL_REVIEW_STATE, form({ destinationAccount: '100200300401' }));

    expect(state.fieldErrors).toEqual([{ field: 'destinationAccount', message: BOOKING_MESSAGES.destinationAccountInvalid }]);
    expect(state.problem).toBeNull();
  });

  it('tells the person to reload when the case changed', async () => {
    submit.mockRejectedValue(problem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'Changed.'));

    const state = await submitBookingAction(INITIAL_REVIEW_STATE, form({ destinationAccount: '100200300401' }));

    expect(state.problem).toEqual({ message: REVIEW_MESSAGES.caseChanged, reload: true });
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it('asks for a reload when the form has no valid case id, key or version, and sends nothing', async () => {
    const state = await submitBookingAction(INITIAL_REVIEW_STATE, form({ destinationAccount: '100200300401', idempotencyKey: 'x' }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.problem?.reload).toBe(true);
  });
});

describe('checkBookingAction (loan-booking: "Self-check refusal shown on the page")', () => {
  it('sends the version and the key, then revalidates the case page', async () => {
    check.mockResolvedValue(result(ApplicationStatus.Booked));

    const state = await checkBookingAction(INITIAL_REVIEW_STATE, form());

    expect(check).toHaveBeenCalledWith(CASE_ID, { version: 6 }, KEY);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
    expect(state).toEqual(INITIAL_REVIEW_STATE);
  });

  it('shows the refusal title and the rule when the maker checks', async () => {
    check.mockRejectedValue(problem(HTTP_STATUS.Forbidden, ProblemCode.SelfCheckNotAllowed, BOOKING_MESSAGES.selfCheck));

    const state = await checkBookingAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem?.message).toBe(`You can't check your own booking. ${BOOKING_MESSAGES.selfCheck}`);
  });

  it('shows the API sentence when the service is unavailable', async () => {
    check.mockRejectedValue(problem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'Try again shortly.'));

    const state = await checkBookingAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem).toEqual({ message: 'Try again shortly.', reload: false });
  });

  it('ends the session on a 401', async () => {
    check.mockRejectedValue(problem(HTTP_STATUS.Unauthorized, ProblemCode.AuthenticationRequired, 'Sign in.'));

    await expect(checkBookingAction(INITIAL_REVIEW_STATE, form())).rejects.toBeInstanceOf(nav.RedirectSignal);
  });
});

describe('retryBookingAction and retryDisbursementAction (loan-booking, loan-disbursement)', () => {
  it('sends a booking retry with the version and the key', async () => {
    retryBook.mockResolvedValue(result(ApplicationStatus.Booked));

    const state = await retryBookingAction(INITIAL_REVIEW_STATE, form());

    expect(retryBook).toHaveBeenCalledWith(CASE_ID, { version: 6 }, KEY);
    expect(state).toEqual(INITIAL_REVIEW_STATE);
  });

  it('says so when a booking retry leaves the case failed, and still re-reads the case', async () => {
    retryBook.mockResolvedValue(result(ApplicationStatus.BookingFailed));

    const state = await retryBookingAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem?.message).toMatch(/did not succeed/);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
  });

  it('says so when a payout retry leaves the case booked', async () => {
    retryPayout.mockResolvedValue(result(ApplicationStatus.Booked));

    const state = await retryDisbursementAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem?.message).toMatch(/did not succeed/);
  });

  it('says another request completed the payout', async () => {
    retryPayout.mockResolvedValue(result(ApplicationStatus.Booked, 'completed by another request'));

    const state = await retryDisbursementAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem).toEqual({ message: 'Another request already completed the payout. Reload the case to see it.', reload: true });
  });

  it('shows the API sentence and offers a reload when the cause cannot be retried', async () => {
    const detail = BOOKING_MESSAGES.retryNotAvailable('mismatch');
    retryPayout.mockRejectedValue(problem(HTTP_STATUS.Conflict, ProblemCode.RetryNotAvailable, detail));

    const state = await retryDisbursementAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem).toEqual({ message: detail, reload: true });
  });

  it('tells the person to reload when the page is stale (payout retry)', async () => {
    retryPayout.mockRejectedValue(problem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'Changed.'));

    const state = await retryDisbursementAction(INITIAL_REVIEW_STATE, form());

    expect(state.problem).toEqual({ message: REVIEW_MESSAGES.caseChanged, reload: true });
  });
});
