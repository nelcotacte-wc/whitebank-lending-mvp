import { INPUT_MESSAGES, ProblemCode } from '@whitebank-lending-mvp/core/api';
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
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => ({
  ...(await importOriginal<typeof ApiClient>()),
  submitApplication: vi.fn(),
}));

import { INITIAL_APPLICATION_FORM_STATE } from '@whitebank-lending-mvp/ui';
import { ApiProblem, submitApplication } from '@/lib/api-client';
import { submitApplicationAction } from './actions';

const submit = vi.mocked(submitApplication);

const KEY = '33333333-3333-4333-8333-333333333333';
const MARIA = '11111111-1111-4111-8111-111111111111';

const VALUES = {
  applicantId: MARIA,
  amount: '150000.00',
  tenorMonths: '24',
  declaredMonthlyIncome: '85000.00',
  verifiedMonthlyIncome: '85000.00',
  consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'] as const,
};

function formData(overrides: Partial<Record<'applicantId' | 'amount' | 'tenorMonths', string>> = {}, key: string | null = KEY): FormData {
  const data = new FormData();
  if (key !== null) {
    data.set('idempotencyKey', key);
  }
  data.set('applicantId', overrides.applicantId ?? VALUES.applicantId);
  data.set('amount', overrides.amount ?? VALUES.amount);
  data.set('tenorMonths', overrides.tenorMonths ?? VALUES.tenorMonths);
  data.set('declaredMonthlyIncome', VALUES.declaredMonthlyIncome);
  data.set('verifiedMonthlyIncome', VALUES.verifiedMonthlyIncome);
  for (const consent of VALUES.consents) {
    data.append('consents', consent);
  }
  return data;
}

function created(id: string, replayed = false): ApiClient.SubmitApplicationResult {
  return { detail: { id } as ApiClient.SubmitApplicationResult['detail'], replayed };
}

function run(data: FormData = formData()) {
  return submitApplicationAction(INITIAL_APPLICATION_FORM_STATE, data);
}

beforeEach(() => {
  submit.mockReset();
  nav.redirect.mockClear();
});

describe('submitApplicationAction request (loan-applications: Submit a valid application)', () => {
  it('sends amounts as typed, the tenor as an integer, the consents as a list, and the key', async () => {
    submit.mockResolvedValue(created('9f000000-0000-4000-8000-000000001001'));

    await run().catch(() => undefined);

    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit).toHaveBeenCalledWith(
      {
        applicantId: MARIA,
        amount: '150000.00',
        tenorMonths: 24,
        declaredMonthlyIncome: '85000.00',
        verifiedMonthlyIncome: '85000.00',
        consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
      },
      KEY,
    );
  });

  it('keeps the amount exactly as typed, not as a number', async () => {
    submit.mockResolvedValue(created('9f000000-0000-4000-8000-000000001001'));

    await run(formData({ amount: '189119.88' })).catch(() => undefined);

    expect(submit.mock.calls[0]![0].amount).toBe('189119.88');
  });

  it('trims the typed amounts before sending them', async () => {
    submit.mockResolvedValue(created('9f000000-0000-4000-8000-000000001001'));

    await run(formData({ amount: ' 150000.00 ', tenorMonths: ' 24 ' })).catch(() => undefined);

    expect(submit.mock.calls[0]![0]).toMatchObject({ amount: '150000.00', tenorMonths: 24 });
  });

  it('leaves the product limits to the API: an out-of-range amount and tenor are still sent', async () => {
    submit.mockResolvedValue(created('9f000000-0000-4000-8000-000000001001'));

    await run(formData({ amount: '600000', tenorMonths: '120' })).catch(() => undefined);

    expect(submit.mock.calls[0]![0]).toMatchObject({ amount: '600000', tenorMonths: 120 });
  });
});

describe('submitApplicationAction input checks (Server Actions are public endpoints)', () => {
  const MESSAGES = INPUT_MESSAGES;

  it.each([
    ['12.5', 'a tenor with decimals'],
    ['abc', 'a non-numeric tenor'],
    ['-6', 'a negative tenor'],
    ['1e2', 'an exponent tenor'],
    ['99999999999999999999', 'a tenor too large to be a safe integer'],
  ])('refuses %s (%s) with the tenorInvalid message and never calls the API', async (tenorMonths) => {
    const state = await run(formData({ tenorMonths }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'tenorMonths', message: MESSAGES.tenorInvalid }]);
    expect(state.problem).toBeNull();
    expect(state.values?.tenorMonths).toBe(tenorMonths);
  });

  it('asks for the tenor when it is blank', async () => {
    const state = await run(formData({ tenorMonths: '  ' }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'tenorMonths', message: MESSAGES.tenorRequired }]);
  });

  it.each(['12abc', '1,000', '1e5', '-5', '1.234', '12345678901234.00', '.5', 'NaN'])(
    'refuses the amount "%s" with the amountInvalid message and never calls the API',
    async (amount) => {
      const state = await run(formData({ amount }));

      expect(submit).not.toHaveBeenCalled();
      expect(state.fieldErrors).toEqual([{ field: 'amount', message: MESSAGES.amountInvalid }]);
    },
  );

  it('asks for the amount when it is blank', async () => {
    const state = await run(formData({ amount: '' }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'amount', message: MESSAGES.amountRequired }]);
  });

  it.each([
    ['declaredMonthlyIncome', MESSAGES.declaredIncomeRequired],
    ['verifiedMonthlyIncome', MESSAGES.verifiedIncomeRequired],
  ] as const)('asks for %s when it is blank', async (field, message) => {
    const data = formData();
    data.set(field, '');

    const state = await run(data);

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field, message }]);
  });

  it.each(['declaredMonthlyIncome', 'verifiedMonthlyIncome'] as const)('refuses a non-decimal %s', async (field) => {
    const data = formData();
    data.set(field, '85,000');

    const state = await run(data);

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field, message: MESSAGES.incomeInvalid }]);
  });

  it('refuses an applicant id that is not a UUID', async () => {
    const state = await run(formData({ applicantId: 'maria-santos' }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'applicantId', message: MESSAGES.applicantUnknown }]);
  });

  it('asks for an applicant when none was sent', async () => {
    const state = await run(formData({ applicantId: '' }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'applicantId', message: MESSAGES.applicantRequired }]);
  });

  it('reports every refused field at once, keeping what was typed', async () => {
    const state = await run(formData({ amount: 'lots', tenorMonths: 'soon' }));

    expect(submit).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([
      { field: 'amount', message: MESSAGES.amountInvalid },
      { field: 'tenorMonths', message: MESSAGES.tenorInvalid },
    ]);
    expect(state.values).toMatchObject({ amount: 'lots', tenorMonths: 'soon' });
  });

  it('refuses a key that is not a UUID with the reload message', async () => {
    const state = await run(formData({}, 'not-a-key'));

    expect(submit).not.toHaveBeenCalled();
    expect(state.problem?.message).toMatch(/reload/i);
    expect(state.fieldErrors).toEqual([]);
  });

  it('does not redirect when the input is refused', async () => {
    await run(formData({ tenorMonths: 'abc' }));

    expect(nav.redirect).not.toHaveBeenCalled();
  });
});

describe('submitApplicationAction success', () => {
  it('redirects to the new case on a 201', async () => {
    submit.mockResolvedValue(created('9f000000-0000-4000-8000-000000001001'));

    await expect(run()).rejects.toMatchObject({ url: '/cases/9f000000-0000-4000-8000-000000001001' });
  });

  it('redirects to the same case on a 200 replay of the key', async () => {
    submit.mockResolvedValue(created('9f000000-0000-4000-8000-000000001001', true));

    await expect(run()).rejects.toMatchObject({ url: '/cases/9f000000-0000-4000-8000-000000001001' });
  });
});

describe('submitApplicationAction refusals', () => {
  it('returns the 422 field errors next to their fields and keeps the values (Out-of-limit amount in the form)', async () => {
    const message = 'Amount must be between ₱20,000.00 and ₱500,000.00.';
    submit.mockRejectedValue(
      new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input.', {
        fieldErrors: [{ field: 'amount', message }],
        requestId: 'req-1',
      }),
    );

    const state = await run(formData({ amount: '600000' }));

    expect(state.fieldErrors).toEqual([{ field: 'amount', message }]);
    expect(state.problem).toBeNull();
    expect(state.values).toEqual({ ...VALUES, amount: '600000', consents: [...VALUES.consents] });
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('puts the errors for fields the form does not show into the problem message', async () => {
    submit.mockRejectedValue(
      new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input.', {
        fieldErrors: [
          { field: 'amount', message: 'Amount is required.' },
          { field: 'Idempotency-Key', message: 'Idempotency-Key must be a UUID.' },
        ],
      }),
    );

    const state = await run();

    expect(state.fieldErrors).toEqual([{ field: 'amount', message: 'Amount is required.' }]);
    expect(state.problem).toEqual({ message: 'Idempotency-Key must be a UUID.' });
  });

  it('falls back to the API detail for a 422 with no field errors', async () => {
    submit.mockRejectedValue(new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input.'));

    const state = await run();

    expect(state.fieldErrors).toEqual([]);
    expect(state.problem).toEqual({
      message:
        'The request has invalid input. Nothing was saved. Check the details and submit again. If it keeps failing, contact support.',
    });
  });

  it('returns the duplicate message with the open case to link to (Duplicate shown in the form)', async () => {
    const detail = 'Joel Reyes already has an open Personal loan application (APP-1002).';
    submit.mockRejectedValue(
      new ApiProblem(409, ProblemCode.DuplicateOpenApplication, detail, { openApplicationId: '9f000000-0000-4000-8000-000000001002' }),
    );

    const state = await run();

    expect(state.problem).toEqual({ message: detail, openApplicationId: '9f000000-0000-4000-8000-000000001002' });
    expect(state.fieldErrors).toEqual([]);
    expect(state.values?.applicantId).toBe(MARIA);
  });

  it('tells the user to reload the form when the key was used for a different request', async () => {
    submit.mockRejectedValue(
      new ApiProblem(409, ProblemCode.IdempotencyKeyReused, 'That Idempotency-Key was already used for a different request.'),
    );

    const state = await run();

    expect(state.problem?.message).toMatch(/reload the page/i);
    expect(state.problem?.openApplicationId).toBeUndefined();
    expect(state.values).not.toBeNull();
  });

  it('sends a 401 to the session end with only the fixed reason', async () => {
    submit.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, '<script>alert(1)</script>'));

    await expect(run()).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });

  it.each([
    [503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', 'req-9'],
    [403, ProblemCode.RoleNotAllowed, 'Your role (Approver) cannot use this.', 'req-3'],
    [500, ProblemCode.InternalError, 'Something went wrong. Try again shortly.', undefined],
  ])('returns the API message for a %i, with the request id when there is one', async (status, code, detail, requestId) => {
    submit.mockRejectedValue(new ApiProblem(status, code, detail, requestId ? { requestId } : {}));

    const state = await run();

    const nextStep = requestId
      ? 'Nothing was saved. Check the details and submit again. If it keeps failing, give the request id to support.'
      : 'Nothing was saved. Check the details and submit again. If it keeps failing, contact support.';
    expect(state.problem?.message).toBe(`${requestId ? `${detail} (Request id: ${requestId})` : detail} ${nextStep}`);
    expect(state.fieldErrors).toEqual([]);
    expect(state.values).not.toBeNull();
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('does not call the API without an idempotency key', async () => {
    const state = await run(formData({}, null));

    expect(submit).not.toHaveBeenCalled();
    expect(state.problem?.message).toMatch(/reload/i);
  });

  it('lets an unexpected, non-API error reach the error boundary', async () => {
    submit.mockRejectedValue(new TypeError('boom'));

    await expect(run()).rejects.toThrow('boom');
  });
});
