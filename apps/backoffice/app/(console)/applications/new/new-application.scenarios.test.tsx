import type * as ApiClient from '@/lib/api-client';
import { HTTP_STATUS, INPUT_MESSAGES, ProblemCode } from '@whitebank-lending-mvp/core/api';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FORM_OPTIONS,
  JOEL_CASE_ID,
  JOEL_ID,
  joelReferredCase,
  mariaApprovedCase,
  MARIA_ID,
} from '@/test-support/application-fixtures';

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return {
    RedirectSignal,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url);
    }),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>();
  return { ...actual, getApplicationFormOptions: vi.fn(), getConsoleHome: vi.fn(), submitApplication: vi.fn() };
});

import { ApiProblem, getApplicationFormOptions, getConsoleHome, submitApplication } from '@/lib/api-client';
import { submitApplicationAction } from './actions';
import NewApplicationPage from './page';

const optionsMock = vi.mocked(getApplicationFormOptions);
const submitMock = vi.mocked(submitApplication);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const OUT_OF_LIMIT = 'Amount must be between ₱20,000.00 and ₱500,000.00.';

/** A Server Action that redirects throws a signal; the framework handles it, so the test's boundary shows where it went. */
class Boundary extends Component<{ readonly children: ReactNode }, { readonly signal: unknown }> {
  override state = { signal: null as unknown };
  static getDerivedStateFromError(signal: unknown) {
    return { signal };
  }
  override render() {
    const { signal } = this.state;
    return signal === null ? this.props.children : <p role="status">Redirected to {(signal as { url: string }).url}</p>;
  }
}

async function openForm() {
  return render(<Boundary>{await NewApplicationPage()}</Boundary>);
}

interface Entered {
  applicantId?: string;
  amount?: string;
  tenor?: string;
  declared?: string;
  verified?: string;
  consents?: readonly string[];
}

const APPLICANT_LABELS: Record<string, string> = { [JOEL_ID]: 'Joel Reyes (SYN-0002)', [MARIA_ID]: 'Maria Santos (SYN-0001)' };

const ALL_CONSENTS = ['Credit bureau check', 'Data processing (Data Privacy Act)', 'Terms and conditions'];

/** The Applicant field is a styled list (loan-applications "The applicant is chosen from a styled list"): open it from the keyboard, then choose the option. */
function chooseApplicant(optionName: string): void {
  const trigger = screen.getByRole('combobox', { name: 'Applicant' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: optionName }));
}

function fill(entered: Entered = {}) {
  const values = {
    applicantId: JOEL_ID,
    amount: '200000.00',
    tenor: '24',
    declared: '40000.00',
    verified: '40000.00',
    consents: ALL_CONSENTS,
    ...entered,
  };
  chooseApplicant(APPLICANT_LABELS[values.applicantId] ?? values.applicantId);
  fireEvent.change(screen.getByLabelText('Loan amount (PHP)'), { target: { value: values.amount } });
  fireEvent.change(screen.getByLabelText('Tenor (months)'), { target: { value: values.tenor } });
  fireEvent.change(screen.getByLabelText('Declared monthly income (PHP)'), { target: { value: values.declared } });
  fireEvent.change(screen.getByLabelText('Verified monthly income (PHP)'), { target: { value: values.verified } });
  for (const label of values.consents) {
    fireEvent.click(screen.getByLabelText(label));
  }
}

const submitButton = () => screen.getByRole('button', { name: /Submit application|Running checks/ });

function problem(status: number, code: ProblemCode, detail: string, extra: ConstructorParameters<typeof ApiProblem>[3] = {}) {
  return new ApiProblem(status, code, detail, extra);
}

beforeEach(() => {
  nav.redirect.mockClear();
  optionsMock.mockReset();
  submitMock.mockReset();
  optionsMock.mockResolvedValue(FORM_OPTIONS);
  vi.mocked(getConsoleHome).mockResolvedValue({ user: { id: 'u-paolo', displayName: 'Paolo Tan', role: 'loan_officer' }, console: 'backoffice', available: [], upcoming: [] });
  // React logs errors it hands to a boundary; the redirect signal is expected here.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Other roles do not get the form (loan-applications)', () => {
  const DETAIL = 'Your role (Approver) is not allowed to open this page.';

  it('shows the "not allowed" view naming her role and no form to the approver', async () => {
    optionsMock.mockRejectedValue(problem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, DETAIL));
    render(await NewApplicationPage());

    expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(DETAIL);
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit application' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Loan amount (PHP)')).not.toBeInTheDocument();
  });

  it('offers the applicants to nobody when the API refuses', async () => {
    optionsMock.mockRejectedValue(problem(HTTP_STATUS.Forbidden, ProblemCode.RoleNotAllowed, DETAIL));
    const { container } = render(await NewApplicationPage());

    expect(container).not.toHaveTextContent('Maria Santos');
    expect(container).not.toHaveTextContent('SYN-0001');
  });

  it('ends the session when the API answers 401', async () => {
    optionsMock.mockRejectedValue(problem(HTTP_STATUS.Unauthorized, ProblemCode.SessionExpired, 'Your session expired.'));

    await expect(NewApplicationPage()).rejects.toMatchObject({ url: '/session/end?reason=expired' });
  });

  it('shows what happened, the request id and a retry link to the form when the API fails', async () => {
    optionsMock.mockRejectedValue(
      problem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', {
        requestId: 'req-3301',
      }),
    );
    render(await NewApplicationPage());

    expect(screen.getByText(/The service is not reachable\. Try again shortly\./)).toBeVisible();
    expect(screen.getByText('req-3301')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute('href', '/applications/new');
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });
});

describe('The loan officer gets the form', () => {
  it('shows the product, the seeded applicants with their references, the fields, three unchecked consents and the submit button', async () => {
    await openForm();

    expect(screen.getByRole('heading', { name: 'New application' })).toBeVisible();
    expect(screen.getByText('Product: Personal loan v1')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Applicant' })).toHaveTextContent('Choose an applicant');
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Applicant' }), { key: 'Enter' });
    const applicants = screen.getAllByRole('option').map((option) => option.textContent);
    expect(applicants).toEqual(['Maria Santos (SYN-0001)', 'Joel Reyes (SYN-0002)', 'Ramon Cruz (SYN-0003)']);
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.getByText('₱20,000.00 to ₱500,000.00')).toBeVisible();
    expect(screen.getByText('6 to 36 months')).toBeVisible();
    for (const label of ALL_CONSENTS) {
      expect(screen.getByLabelText(label)).not.toBeChecked();
    }
    expect(screen.getByText('Consent text version v1', { selector: '#consent-credit_bureau_check-version' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled();
  });

  it('sends nothing and shows each required message when the empty form is submitted', async () => {
    await openForm();
    fireEvent.click(submitButton());

    expect(await screen.findByText('Choose an applicant.')).toBeVisible();
    expect(screen.getByText('Enter the loan amount.')).toBeVisible();
    expect(screen.getByText('Enter the tenor in months.')).toBeVisible();
    expect(screen.getByText('Enter declared monthly income.')).toBeVisible();
    expect(screen.getByText('Enter verified monthly income.')).toBeVisible();
    expect(screen.getByText('All three consents are required before submitting.')).toBeVisible();
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('sends nothing when one consent is not given', async () => {
    await openForm();
    fill({ consents: ['Credit bureau check', 'Terms and conditions'] });
    fireEvent.click(submitButton());

    expect(await screen.findByText('All three consents are required before submitting.')).toBeVisible();
    expect(submitMock).not.toHaveBeenCalled();
  });
});

describe('Out-of-limit amount in the form (loan-applications)', () => {
  it('shows "Amount must be between ₱20,000.00 and ₱500,000.00." at the amount field for "600000" and keeps the other values', async () => {
    await openForm();
    fill({ amount: '600000' });
    fireEvent.click(submitButton());

    const message = await screen.findByText(OUT_OF_LIMIT);
    expect(message).toHaveAttribute('id', 'amount-error');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAccessibleDescription(expect.stringContaining(OUT_OF_LIMIT));
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('600000');
    expect(screen.getByLabelText('Applicant')).toHaveTextContent('Joel Reyes (SYN-0002)');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveValue('40000.00');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveValue('40000.00');
    for (const label of ALL_CONSENTS) {
      expect(screen.getByLabelText(label)).toBeChecked();
    }
  });

  it('shows the API\'s amount message at the amount field and keeps what was entered when the API refuses an amount the form let through', async () => {
    // The product's limits live in the API; a form loaded with stale limits can still be refused there.
    optionsMock.mockResolvedValue({ ...FORM_OPTIONS, product: { ...FORM_OPTIONS.product, maxAmount: '1000000.00' } });
    submitMock.mockRejectedValue(
      problem(HTTP_STATUS.UnprocessableEntity, ProblemCode.ValidationFailed, 'Some fields are invalid.', {
        fieldErrors: [{ field: 'amount', message: OUT_OF_LIMIT }],
      }),
    );
    await openForm();
    fill({ amount: '600000' });
    fireEvent.click(submitButton());

    const message = await screen.findByText(OUT_OF_LIMIT);
    expect(message).toHaveAttribute('id', 'amount-error');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('600000');
    expect(screen.getByLabelText('Applicant')).toHaveTextContent('Joel Reyes (SYN-0002)');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveValue('40000.00');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveValue('40000.00');
    for (const label of ALL_CONSENTS) {
      expect(screen.getByLabelText(label)).toBeChecked();
    }
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('puts an API tenor error next to the tenor field and nowhere else', async () => {
    submitMock.mockRejectedValue(
      problem(HTTP_STATUS.UnprocessableEntity, ProblemCode.ValidationFailed, 'Some fields are invalid.', {
        fieldErrors: [{ field: 'tenorMonths', message: 'Tenor must be 6 to 36 months.' }],
      }),
    );
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByText('Tenor must be 6 to 36 months.')).toHaveAttribute('id', 'tenorMonths-error');
    expect(screen.queryByText(OUT_OF_LIMIT)).not.toBeInTheDocument();
    // The only form-level message is the count; the field's own text stays next to the field.
    expect(screen.getByRole('alert')).toHaveTextContent('Fix the 1 highlighted field.');
    expect(screen.getByRole('alert')).not.toHaveTextContent('Tenor must be');
  });

  it('shows an API error about a field the form does not have as one message above the form', async () => {
    submitMock.mockRejectedValue(
      problem(HTTP_STATUS.UnprocessableEntity, ProblemCode.ValidationFailed, 'Some fields are invalid.', {
        fieldErrors: [{ field: 'Idempotency-Key', message: 'The Idempotency-Key must be a UUID.' }],
      }),
    );
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent('The Idempotency-Key must be a UUID.');
  });

  it.each([
    ['19999.99', 'below the minimum'],
    ['500000.01', 'above the maximum'],
    ['150000.005', 'with three decimals'],
  ])('refuses the amount %s (%s) in the form and sends nothing', async (amount) => {
    await openForm();
    fill({ amount });
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAttribute('aria-invalid', 'true'));
    expect(submitMock).not.toHaveBeenCalled();
  });

  it.each([['5'], ['37']])('refuses a tenor of %s months with "Tenor must be 6 to 36 months." and sends nothing', async (tenor) => {
    await openForm();
    fill({ tenor });
    fireEvent.click(submitButton());

    expect(await screen.findByText('Tenor must be 6 to 36 months.')).toBeVisible();
    expect(submitMock).not.toHaveBeenCalled();
  });

  it.each([
    ['20000.00', '6'],
    ['500000.00', '36'],
  ])('lets the limits themselves through: amount %s over %s months', async (amount, tenor) => {
    submitMock.mockResolvedValue({ detail: joelReferredCase(), replayed: false });
    await openForm();
    fill({ amount, tenor });
    fireEvent.click(submitButton());

    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1));
    expect(submitMock.mock.calls[0]?.[0]).toMatchObject({ amount, tenorMonths: Number(tenor) });
  });
});

describe('Duplicate shown in the form (loan-applications)', () => {
  const DUPLICATE = 'Joel Reyes already has an open Personal loan application (APP-1002).';

  beforeEach(() => {
    submitMock.mockRejectedValue(
      problem(HTTP_STATUS.Conflict, ProblemCode.DuplicateOpenApplication, DUPLICATE, { openApplicationId: JOEL_CASE_ID }),
    );
  });

  it('shows "Joel Reyes already has an open Personal loan application (APP-1002)." above the form', async () => {
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(DUPLICATE);
  });

  it('links to the open application APP-1002', async () => {
    await openForm();
    fill();
    fireEvent.click(submitButton());

    const link = await within(await screen.findByRole('alert')).findByRole('link');
    expect(link).toHaveAttribute('href', `/cases/${JOEL_CASE_ID}`);
  });

  it('keeps what was entered and does not go to a case', async () => {
    await openForm();
    fill();
    fireEvent.click(submitButton());

    await screen.findByRole('alert');
    expect(screen.getByLabelText('Applicant')).toHaveTextContent('Joel Reyes (SYN-0002)');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('200000.00');
    expect(nav.redirect).not.toHaveBeenCalled();
  });

  it('shows no link when the API names no open case', async () => {
    submitMock.mockRejectedValue(problem(HTTP_STATUS.Conflict, ProblemCode.DuplicateOpenApplication, DUPLICATE));
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(DUPLICATE);
    expect(within(screen.getByRole('alert')).queryByRole('link')).not.toBeInTheDocument();
  });
});

describe('Double-click on Submit (loan-applications: page level)', () => {
  it('sends the same idempotency key every time and lands on one case page', async () => {
    let finish: (() => void) | undefined;
    submitMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ detail: mariaApprovedCase(), replayed: false });
        }),
    );
    await openForm();
    fill({ applicantId: MARIA_ID, amount: '150000.00', declared: '85000.00', verified: '85000.00' });

    const button = submitButton();
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() => expect(submitMock).toHaveBeenCalled());
    await act(async () => {
      finish?.();
      await Promise.resolve();
    });

    expect(await screen.findByText(/^Redirected to/)).toHaveTextContent(`Redirected to /cases/${mariaApprovedCase().id}`);
    const keys = submitMock.mock.calls.map((call) => call[1]);
    expect(new Set(keys).size).toBe(1);
    expect(keys[0]).toMatch(UUID);
    expect(nav.redirect).toHaveBeenCalledTimes(1);
    expect(nav.redirect).toHaveBeenCalledWith(`/cases/${mariaApprovedCase().id}`);
  });

  it('disables the button and says checks are running while the submission is in flight', async () => {
    let finish: (() => void) | undefined;
    submitMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () => resolve({ detail: joelReferredCase(), replayed: false });
        }),
    );
    await openForm();
    fill();
    fireEvent.click(submitButton());

    await waitFor(() => expect(screen.getByRole('button', { name: /Running checks/ })).toBeDisabled());
    expect(submitMock).toHaveBeenCalledTimes(1);
    // Finish the attempt: React shares one pending-action queue across renders, so a hung one would hold up later tests.
    await act(async () => {
      finish?.();
      await Promise.resolve();
    });
    await screen.findByRole('status');
  });

  it('puts the key in the form once as a hidden field', async () => {
    const { container } = await openForm();

    const keys = container.querySelectorAll('input[name="idempotencyKey"]');
    expect(keys).toHaveLength(1);
    expect(keys[0]).toHaveAttribute('type', 'hidden');
    expect((keys[0] as HTMLInputElement).value).toMatch(UUID);
  });

  it('gives each newly loaded form its own key, so a second application is not mistaken for a retry', async () => {
    const first = await openForm();
    const firstKey = (first.container.querySelector('input[name="idempotencyKey"]') as HTMLInputElement).value;
    first.unmount();
    const second = await openForm();
    const secondKey = (second.container.querySelector('input[name="idempotencyKey"]') as HTMLInputElement).value;

    expect(secondKey).not.toBe(firstKey);
  });

  it('sends the typed values as strings, trimmed, with the tenor as a whole number and the consents given', async () => {
    submitMock.mockResolvedValue({ detail: joelReferredCase(), replayed: false });
    await openForm();
    fill({ amount: ' 200000.00 ', tenor: ' 24 ' });
    fireEvent.click(submitButton());

    await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1));
    expect(submitMock.mock.calls[0]?.[0]).toEqual({
      applicantId: JOEL_ID,
      amount: '200000.00',
      tenorMonths: 24,
      declaredMonthlyIncome: '40000.00',
      verifiedMonthlyIncome: '40000.00',
      consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
    });
  });
});

describe('after a submission', () => {
  it('goes to the new case page on success', async () => {
    submitMock.mockResolvedValue({ detail: joelReferredCase(), replayed: false });
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByText(/^Redirected to/)).toHaveTextContent(`Redirected to /cases/${JOEL_CASE_ID}`);
  });

  it('goes to the same case when the API answers a repeat of the same key with the original case', async () => {
    submitMock.mockResolvedValue({ detail: joelReferredCase(), replayed: true });
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByText(/^Redirected to/)).toHaveTextContent(`Redirected to /cases/${JOEL_CASE_ID}`);
    expect(nav.redirect).toHaveBeenCalledTimes(1);
  });

  it('ends the session when the API answers 401', async () => {
    submitMock.mockRejectedValue(problem(HTTP_STATUS.Unauthorized, ProblemCode.SessionExpired, 'Your session expired.'));
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByText(/^Redirected to/)).toHaveTextContent('Redirected to /session/end?reason=expired');
  });

  it('tells the officer to reload when the key was already used for a different application', async () => {
    submitMock.mockRejectedValue(
      problem(HTTP_STATUS.Conflict, ProblemCode.IdempotencyKeyReused, 'Idempotency key already used for a different request'),
    );
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This form was already used for a different application. Reload the page to start a new one.',
    );
  });

  it('shows what happened and the request id, keeping what was entered, when the service is unavailable', async () => {
    submitMock.mockRejectedValue(
      problem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', {
        requestId: 'req-9902',
      }),
    );
    await openForm();
    fill();
    fireEvent.click(submitButton());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The service is not reachable. Try again shortly. (Request id: req-9902)',
    );
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('200000.00');
    expect(submitButton()).toBeEnabled();
  });

  it('allows a second attempt with the same key after a refusal', async () => {
    submitMock
      .mockRejectedValueOnce(problem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'))
      .mockResolvedValueOnce({ detail: joelReferredCase(), replayed: false });
    await openForm();
    fill();
    fireEvent.click(submitButton());
    await screen.findByRole('alert');
    fireEvent.click(submitButton());

    expect(await screen.findByText(/^Redirected to/)).toHaveTextContent(`Redirected to /cases/${JOEL_CASE_ID}`);
    const keys = submitMock.mock.calls.map((call) => call[1]);
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });
});

describe('the Server Action on its own (a public endpoint)', () => {
  const INITIAL = { fieldErrors: [], problem: null, values: null };

  function formData(entries: Record<string, string | readonly string[]>): FormData {
    const data = new FormData();
    for (const [name, value] of Object.entries(entries)) {
      for (const each of Array.isArray(value) ? value : [value]) {
        data.append(name, each as string);
      }
    }
    return data;
  }

  const KEY = '33333333-3333-4333-8333-333333333333';
  const VALID = {
    applicantId: JOEL_ID,
    amount: '200000.00',
    tenorMonths: '24',
    declaredMonthlyIncome: '40000.00',
    verifiedMonthlyIncome: '40000.00',
    consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
  };

  it('refuses a post without an idempotency key and never calls the API', async () => {
    const state = await submitApplicationAction(INITIAL, formData(VALID));

    expect(state.problem?.message).toBe('This form has expired. Reload the page and try again.');
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('refuses a post with an empty idempotency key', async () => {
    const state = await submitApplicationAction(INITIAL, formData({ ...VALID, idempotencyKey: '' }));

    expect(state.problem?.message).toBe('This form has expired. Reload the page and try again.');
    expect(submitMock).not.toHaveBeenCalled();
  });

  it('refuses a tenor that is not a whole number with the shared wording, and never calls the API with NaN', async () => {
    const state = await submitApplicationAction(INITIAL, formData({ ...VALID, tenorMonths: '12.5', idempotencyKey: KEY }));

    expect(submitMock).not.toHaveBeenCalled();
    expect(state.fieldErrors).toEqual([{ field: 'tenorMonths', message: INPUT_MESSAGES.tenorInvalid }]);
  });

  it('drops a consent value it does not know instead of forwarding it', async () => {
    submitMock.mockResolvedValue({ detail: joelReferredCase(), replayed: false });

    await expect(
      submitApplicationAction(INITIAL, formData({ ...VALID, consents: [...VALID.consents, 'marketing'], idempotencyKey: KEY })),
    ).rejects.toMatchObject({ url: `/cases/${JOEL_CASE_ID}` });
    expect((submitMock.mock.calls[0]?.[0] as unknown as { consents: string[] }).consents).toEqual(VALID.consents);
  });

  it('lets an unexpected failure surface rather than turning it into a form message', async () => {
    submitMock.mockRejectedValue(new TypeError('boom'));

    await expect(submitApplicationAction(INITIAL, formData({ ...VALID, idempotencyKey: KEY }))).rejects.toThrow('boom');
  });
});

describe('Form at phone width (loan-applications)', () => {
  // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the
  // structure that keeps the form on one column with full-width fields.
  it('has every field, the three consents and "Submit application" in the markup', async () => {
    await openForm();

    for (const label of ['Applicant', 'Loan amount (PHP)', 'Tenor (months)', 'Declared monthly income (PHP)', 'Verified monthly income (PHP)', ...ALL_CONSENTS]) {
      expect(screen.getByLabelText(label)).toBeVisible();
    }
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeVisible();
  });

  it('puts paired fields side by side only from 640 px up', async () => {
    const { container } = await openForm();

    const pairs = [...container.querySelectorAll('form > div.grid')];
    expect(pairs).toHaveLength(2);
    for (const pair of pairs) {
      expect(pair.className).toContain('sm:grid-cols-2');
      expect(pair.className).not.toMatch(/(^|\s)grid-cols-2/);
    }
  });

  it('uses no fixed pixel widths in the page or the form', async () => {
    const { container } = await openForm();

    for (const element of container.querySelectorAll('*')) {
      expect(element.getAttribute('class') ?? '').not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
    }
  });
});
