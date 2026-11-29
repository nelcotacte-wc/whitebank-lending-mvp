import { INPUT_MESSAGES, ProblemCode, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core/api';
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
  recommendApplication: vi.fn(),
  decideApplication: vi.fn(),
  prepareOffer: vi.fn(),
  acceptOffer: vi.fn(),
}));

import { acceptOffer, ApiProblem, decideApplication, prepareOffer, recommendApplication } from '@/lib/api-client';
import { acceptOfferAction, approverDecisionAction, prepareOfferAction, recommendAction } from './actions';
import { INITIAL_REVIEW_STATE } from './review-state';

const recommend = vi.mocked(recommendApplication);
const decide = vi.mocked(decideApplication);
const prepare = vi.mocked(prepareOffer);
const accept = vi.mocked(acceptOffer);

const KEY = '33333333-3333-4333-8333-333333333333';
const CASE_ID = '9f000000-0000-4000-8000-000000001002';

function form(fields: Record<string, string>, identity: Record<string, string | null> = {}): FormData {
  const data = new FormData();
  const merged: Record<string, string | null> = { applicationId: CASE_ID, idempotencyKey: KEY, version: '3', ...identity };
  for (const [name, value] of Object.entries({ ...merged, ...fields })) {
    if (value !== null) {
      data.set(name, value);
    }
  }
  return data;
}

function run(fields: Record<string, string>, identity?: Record<string, string | null>) {
  return recommendAction(INITIAL_REVIEW_STATE, form(fields, identity));
}

function decideRun(fields: Record<string, string>, identity?: Record<string, string | null>) {
  return approverDecisionAction(INITIAL_REVIEW_STATE, form(fields, identity));
}

function problem(status: number, code: ProblemCode, detail: string, fieldErrors: { field: string; message: string }[] = []) {
  return new ApiProblem(status, code, detail, { fieldErrors });
}

beforeEach(() => {
  recommend.mockReset();
  decide.mockReset();
  prepare.mockReset();
  accept.mockReset();
  cache.revalidatePath.mockClear();
  nav.redirect.mockClear();
});

describe('recommendAction request', () => {
  it('sends a counter-offer with exact amount, whole tenor, reason, note, version and the key', async () => {
    recommend.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    const state = await run({
      decision: 'counter_offer',
      amount: ' 120000 ',
      tenorMonths: '36',
      reasonCode: 'RVW_AFFORDABILITY',
      note: ' Lower instalment fits his take-home pay. ',
    });

    expect(recommend).toHaveBeenCalledWith(
      CASE_ID,
      {
        version: 3,
        decision: 'counter_offer',
        amount: '120000',
        tenorMonths: 36,
        reasonCode: 'RVW_AFFORDABILITY',
        note: 'Lower instalment fits his take-home pay.',
      },
      KEY,
    );
    expect(state).toEqual(INITIAL_REVIEW_STATE);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
  });

  it('sends an approval with no terms and no reason code, even if the form still held them', async () => {
    recommend.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await run({ decision: 'approve', amount: '120000', tenorMonths: '36', reasonCode: 'RVW_POLICY' });

    expect(recommend.mock.calls[0]?.[1]).toEqual({ version: 3, decision: 'approve' });
  });

  it('sends a decline with its reason code and note and no terms', async () => {
    recommend.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await run({ decision: 'decline', amount: '120000', tenorMonths: '36', reasonCode: 'RVW_POLICY', note: 'Outside policy.' });

    expect(recommend.mock.calls[0]?.[1]).toEqual({ version: 3, decision: 'decline', reasonCode: 'RVW_POLICY', note: 'Outside policy.' });
  });

  it('leaves whether a reason and note are required to the API', async () => {
    recommend.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await run({ decision: 'decline' });

    expect(recommend.mock.calls[0]?.[1]).toEqual({ version: 3, decision: 'decline' });
  });
});

describe('recommendAction input checks (Server Actions are public endpoints)', () => {
  it.each(['12abc', '1,000', '1e5', '-5', '1.234'])('refuses the amount "%s" without calling the API', async (amount) => {
    const state = await run({ decision: 'counter_offer', amount, tenorMonths: '36' });

    expect(recommend).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'amount', message: INPUT_MESSAGES.amountInvalid }]);
  });

  it.each(['12.5', 'abc', '-6', '99999999999999999999'])('refuses the tenor "%s" without calling the API', async (tenorMonths) => {
    const state = await run({ decision: 'counter_offer', amount: '120000', tenorMonths });

    expect(recommend).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'tenorMonths', message: INPUT_MESSAGES.tenorInvalid }]);
  });

  it('asks for the terms of a counter-offer when they are blank', async () => {
    const state = await run({ decision: 'counter_offer', amount: ' ', tenorMonths: '' });

    expect(state.fieldErrors).toEqual([
      { field: 'amount', message: REVIEW_MESSAGES.counterOfferAmountRequired },
      { field: 'tenorMonths', message: REVIEW_MESSAGES.counterOfferTenorRequired },
    ]);
  });

  it('refuses a reason code that is not on the list', async () => {
    const state = await run({ decision: 'decline', reasonCode: 'RVW_GUT_FEEL', note: 'x' });

    expect(recommend).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeUnknown }]);
  });

  it('refuses an unknown decision', async () => {
    const state = await run({ decision: 'wave_through' });

    expect(recommend).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'decision', message: REVIEW_MESSAGES.decisionInvalid }]);
  });

  it.each([
    ['a missing key', { idempotencyKey: null }],
    ['a key that is not a UUID', { idempotencyKey: 'abc' }],
    ['a missing version', { version: null }],
    ['a version with decimals', { version: '3.5' }],
    ['an id that is not a UUID', { applicationId: '../admin' }],
  ])('asks to reload for %s, without calling the API', async (_name, identity) => {
    const state = await run({ decision: 'approve' }, identity);

    expect(recommend).not.toHaveBeenCalled();
    expect(state.problem).toEqual({ message: 'This form has expired. Reload the case and try again.', reload: true });
  });
});

describe('recommendAction refusals', () => {
  it('shows a 422 next to its fields and keeps the page message empty', async () => {
    recommend.mockRejectedValue(
      problem(422, ProblemCode.ValidationFailed, 'Invalid.', [
        { field: 'reasonCode', message: REVIEW_MESSAGES.overrideReasonRequired },
        { field: 'note', message: REVIEW_MESSAGES.overrideReasonRequired },
      ]),
    );

    const state = await run({ decision: 'counter_offer', amount: '120000', tenorMonths: '36' });

    expect(state.fieldErrors.map(({ field }) => field)).toEqual(['reasonCode', 'note']);
    expect(state.problem).toBeNull();
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it('puts an error for a field the form does not show in the page message', async () => {
    recommend.mockRejectedValue(problem(422, ProblemCode.ValidationFailed, 'Invalid.', [{ field: 'version', message: 'Send the version.' }]));

    const state = await run({ decision: 'approve' });

    expect(state.fieldErrors).toEqual([]);
    expect(state.problem).toEqual({ message: 'Send the version.', reload: true });
  });

  it('words a lost race and offers a reload', async () => {
    recommend.mockRejectedValue(problem(409, ProblemCode.ConcurrentUpdate, 'Changed.'));

    const state = await run({ decision: 'approve' });

    expect(state.problem).toEqual({ message: REVIEW_MESSAGES.caseChanged, reload: true });
  });

  it('shows the API detail for a case that cannot be approved, and says nothing was saved', async () => {
    recommend.mockRejectedValue(problem(409, ProblemCode.NotApprovable, "This case can't be approved."));

    const state = await run({ decision: 'approve' });

    expect(state.problem).toEqual({ message: "This case can't be approved. Nothing was saved.", reload: false });
  });

  it('ends the session on a 401', async () => {
    recommend.mockRejectedValue(problem(401, ProblemCode.SessionExpired, 'Expired.'));

    await expect(run({ decision: 'approve' })).rejects.toThrow('NEXT_REDIRECT /session/end?reason=');
  });

  it('does not swallow an error that is not an API problem', async () => {
    recommend.mockRejectedValue(new Error('boom'));

    await expect(run({ decision: 'approve' })).rejects.toThrow('boom');
  });
});

describe('approverDecisionAction request', () => {
  it('sends an approval with only the version, never terms, a reason or a note', async () => {
    decide.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    const state = await decideRun({ decision: 'approve', reasonCode: 'RVW_POLICY', note: 'left over', amount: '1' });

    expect(decide).toHaveBeenCalledWith(CASE_ID, { version: 3, decision: 'approve' }, KEY);
    expect(state).toEqual(INITIAL_REVIEW_STATE);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
  });

  it('sends a decline with its reason code and note', async () => {
    decide.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await decideRun({ decision: 'decline', reasonCode: 'RVW_POLICY', note: 'Outside policy.' });

    expect(decide.mock.calls[0]?.[1]).toEqual({ version: 3, decision: 'decline', reasonCode: 'RVW_POLICY', note: 'Outside policy.' });
  });

  it('sends a return with its note and no reason code', async () => {
    decide.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await expect(
      decideRun({ decision: 'return', reasonCode: 'RVW_POLICY', note: 'Please re-check the income.' }),
    ).rejects.toBeInstanceOf(nav.RedirectSignal);

    expect(decide.mock.calls[0]?.[1]).toEqual({ version: 3, decision: 'return', note: 'Please re-check the income.' });
  });

  it('redirects to the case list, with the return notice, after a successful return, not back to the case', async () => {
    decide.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await expect(decideRun({ decision: 'return', note: 'Please re-check the income.' })).rejects.toMatchObject({ url: '/cases?notice=returned' });

    expect(nav.redirect).toHaveBeenCalledWith('/cases?notice=returned');
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it('does not redirect after a successful approval or decline', async () => {
    decide.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    await decideRun({ decision: 'approve' });
    await decideRun({ decision: 'decline', reasonCode: 'RVW_POLICY', note: 'Outside policy.' });

    expect(nav.redirect).not.toHaveBeenCalled();
    expect(cache.revalidatePath).toHaveBeenCalledTimes(2);
  });

  it('does not redirect when a return is refused', async () => {
    decide.mockRejectedValue(problem(409, ProblemCode.ConcurrentUpdate, 'Changed.'));

    const state = await decideRun({ decision: 'return', note: 'Please re-check the income.' });

    expect(nav.redirect).not.toHaveBeenCalled();
    expect(state.problem?.reload).toBe(true);
  });

  it('refuses an unknown decision and a reason code that is not on the list', async () => {
    const unknown = await decideRun({ decision: 'rubber_stamp' });
    const badReason = await decideRun({ decision: 'decline', reasonCode: 'RVW_GUT_FEEL', note: 'x' });

    expect(decide).not.toHaveBeenCalled();
    expect(unknown.fieldErrors).toEqual([{ field: 'decision', message: REVIEW_MESSAGES.decisionInvalid }]);
    expect(badReason.fieldErrors).toEqual([{ field: 'reasonCode', message: REVIEW_MESSAGES.reasonCodeUnknown }]);
  });
});

describe('approverDecisionAction refusals', () => {
  it('words a lost race and offers a reload', async () => {
    decide.mockRejectedValue(problem(409, ProblemCode.ConcurrentUpdate, 'Changed.'));

    const state = await decideRun({ decision: 'approve' });

    expect(state.problem).toEqual({ message: 'This case was changed by someone else. Reload the case to see its current state.', reload: true });
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it.each([
    [403, ProblemCode.AuthorityExceeded, '₱480,000.00 is above your approval authority of ₱250,000.00.'],
    [403, ProblemCode.SelfApprovalNotAllowed, REVIEW_MESSAGES.selfApproval],
  ])('shows the API detail of a %i %s refusal', async (status, code, detail) => {
    decide.mockRejectedValue(problem(status, code, detail));

    const state = await decideRun({ decision: 'approve' });

    expect(state.problem).toEqual({ message: `${detail} Nothing was saved.`, reload: false });
  });

  it('asks to reload when the case is no longer RECOMMENDED', async () => {
    decide.mockRejectedValue(problem(409, ProblemCode.InvalidStatusTransition, 'The case is not RECOMMENDED.'));

    const state = await decideRun({ decision: 'approve' });

    expect(state.problem).toEqual({ message: 'The case is not RECOMMENDED.', reload: true });
  });

  it('shows a decline with no note next to the note field', async () => {
    decide.mockRejectedValue(problem(422, ProblemCode.ValidationFailed, 'Invalid.', [{ field: 'note', message: REVIEW_MESSAGES.noteRequired }]));

    const state = await decideRun({ decision: 'decline', reasonCode: 'RVW_POLICY' });

    expect(state.fieldErrors).toEqual([{ field: 'note', message: REVIEW_MESSAGES.noteRequired }]);
  });

  it('ends the session on a 401', async () => {
    decide.mockRejectedValue(problem(401, ProblemCode.SessionInvalid, 'Invalid.'));

    await expect(decideRun({ decision: 'approve' })).rejects.toThrow('NEXT_REDIRECT /session/end?reason=');
  });
});

describe('prepareOfferAction', () => {
  const run = (fields: Record<string, string>) => prepareOfferAction(INITIAL_REVIEW_STATE, form(fields));

  it('asks the API to prepare the offer for the case and revalidates the page', async () => {
    prepare.mockResolvedValue({ offer: {} as ApiClient.PrepareOfferResult['offer'], existing: false });

    const state = await run({});

    expect(prepare).toHaveBeenCalledWith(CASE_ID);
    expect(state).toEqual(INITIAL_REVIEW_STATE);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
  });

  it('asks to reload when the case id is missing, without calling the API', async () => {
    const data = new FormData();

    const state = await prepareOfferAction(INITIAL_REVIEW_STATE, data);

    expect(state.problem?.reload).toBe(true);
    expect(prepare).not.toHaveBeenCalled();
  });

  it('shows the API detail of a core banking outage as it is, with the request id, and keeps the page', async () => {
    const detail = 'Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.';
    prepare.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, detail, { requestId: 'req-9' }));

    const state = await run({});

    expect(state.problem).toEqual({ message: detail, reload: false, requestId: 'req-9' });
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it('shows OFFER_NOT_AVAILABLE with its detail and offers a reload', async () => {
    prepare.mockRejectedValue(problem(409, ProblemCode.OfferNotAvailable, 'An offer can be prepared only for an approved or auto-approved case.'));

    const state = await run({});

    expect(state.problem).toEqual({ message: 'An offer can be prepared only for an approved or auto-approved case.', reload: true });
  });

  it('ends the session on a 401', async () => {
    prepare.mockRejectedValue(problem(401, ProblemCode.SessionInvalid, 'Invalid.'));

    await expect(run({})).rejects.toThrow('NEXT_REDIRECT /session/end?reason=');
  });
});

describe('acceptOfferAction', () => {
  const run = (fields: Record<string, string>, identity?: Record<string, string | null>) =>
    acceptOfferAction(INITIAL_REVIEW_STATE, form(fields, identity));

  it('sends the version and the borrower statement with the page key, and revalidates the page', async () => {
    accept.mockResolvedValue({} as ApiClient.SubmitApplicationResult['detail']);

    const state = await run({ borrowerAccepted: 'true' });

    expect(accept).toHaveBeenCalledWith(CASE_ID, { version: 3, borrowerAccepted: true }, KEY);
    expect(state).toEqual(INITIAL_REVIEW_STATE);
    expect(cache.revalidatePath).toHaveBeenCalledWith(`/cases/${CASE_ID}`);
  });

  it('refuses without the statement, next to its field, and does not call the API', async () => {
    const state = await run({});

    expect(state.fieldErrors).toEqual([{ field: 'borrowerAccepted', message: REVIEW_MESSAGES.borrowerAcceptedRequired }]);
    expect(accept).not.toHaveBeenCalled();
  });

  it('asks to reload when the key is missing, without calling the API', async () => {
    const state = await run({ borrowerAccepted: 'true' }, { idempotencyKey: null });

    expect(state.problem?.reload).toBe(true);
    expect(accept).not.toHaveBeenCalled();
  });

  it('shows the API detail of an e-signature outage as it is and keeps the case as it was', async () => {
    const detail = 'E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.';
    accept.mockRejectedValue(new ApiProblem(503, ProblemCode.DependencyUnavailable, detail));

    const state = await run({ borrowerAccepted: 'true' });

    expect(state.problem).toEqual({ message: detail, reload: false });
    expect(cache.revalidatePath).not.toHaveBeenCalled();
  });

  it('words a lost race and offers a reload', async () => {
    accept.mockRejectedValue(problem(409, ProblemCode.ConcurrentUpdate, 'Changed.'));

    const state = await run({ borrowerAccepted: 'true' });

    expect(state.problem).toEqual({ message: REVIEW_MESSAGES.caseChanged, reload: true });
  });

  it('shows the missing offer with its detail and offers a reload', async () => {
    accept.mockRejectedValue(problem(409, ProblemCode.OfferNotAvailable, REVIEW_MESSAGES.prepareOfferFirst));

    const state = await run({ borrowerAccepted: 'true' });

    expect(state.problem).toEqual({ message: REVIEW_MESSAGES.prepareOfferFirst, reload: true });
  });

  it('shows the API field error for the statement next to it', async () => {
    accept.mockRejectedValue(
      problem(422, ProblemCode.ValidationFailed, 'Invalid.', [{ field: 'borrowerAccepted', message: REVIEW_MESSAGES.borrowerAcceptedRequired }]),
    );

    const state = await run({ borrowerAccepted: 'true' });

    expect(state.fieldErrors).toEqual([{ field: 'borrowerAccepted', message: REVIEW_MESSAGES.borrowerAcceptedRequired }]);
  });

  it('ends the session on a 401', async () => {
    accept.mockRejectedValue(problem(401, ProblemCode.SessionInvalid, 'Invalid.'));

    await expect(run({ borrowerAccepted: 'true' })).rejects.toThrow('NEXT_REDIRECT /session/end?reason=');
  });
});
