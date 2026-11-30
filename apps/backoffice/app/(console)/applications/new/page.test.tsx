import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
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
  getApplicationFormOptions: vi.fn(),
  getConsoleHome: vi.fn(),
  submitApplication: vi.fn(),
}));

import { ApiProblem, getApplicationFormOptions, getConsoleHome, submitApplication } from '@/lib/api-client';
import NewApplicationPage from './page';

const getOptions = vi.mocked(getApplicationFormOptions);
const submit = vi.mocked(submitApplication);
const homeMock = vi.mocked(getConsoleHome);

const MARIA = '11111111-1111-4111-8111-111111111111';
const OPTIONS: Awaited<ReturnType<typeof getApplicationFormOptions>> = {
  applicants: [
    { id: MARIA, displayName: 'Maria Santos', customerReference: 'SYN-0001' },
    { id: '22222222-2222-4222-8222-222222222222', displayName: 'Joel Reyes', customerReference: 'SYN-0002' },
  ],
  product: {
    code: 'personal_loan',
    name: 'Personal loan',
    version: 1,
    label: 'Personal loan v1',
    minAmount: '20000.00',
    maxAmount: '500000.00',
    minTenorMonths: 6,
    maxTenorMonths: 36,
  },
};

/** Stands in for Next's redirect handling: a redirect thrown by the Server Action lands here. */
class RedirectBoundary extends Component<{ readonly children: ReactNode }, { readonly url: string | null }> {
  override state = { url: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    if (error instanceof nav.RedirectSignal) {
      return { url: error.url };
    }
    throw error;
  }
  override render() {
    return this.state.url === null ? this.props.children : <p>Redirected to {this.state.url}</p>;
  }
}

/** The Applicant field is a styled list (loan-applications "The applicant is chosen from a styled list"): open it from the keyboard, then choose the option. */
function chooseApplicant(optionName: string): void {
  const trigger = screen.getByRole('combobox', { name: 'Applicant' });
  fireEvent.keyDown(trigger, { key: 'Enter' });
  fireEvent.click(screen.getByRole('option', { name: optionName }));
}

async function renderPage(): Promise<void> {
  render(<RedirectBoundary>{await NewApplicationPage()}</RedirectBoundary>);
}

function fillValid(): void {
  chooseApplicant('Maria Santos (SYN-0001)');
  fireEvent.change(screen.getByLabelText('Loan amount (PHP)'), { target: { value: '150000.00' } });
  fireEvent.change(screen.getByLabelText('Tenor (months)'), { target: { value: '24' } });
  fireEvent.change(screen.getByLabelText('Declared monthly income (PHP)'), { target: { value: '85000.00' } });
  fireEvent.change(screen.getByLabelText('Verified monthly income (PHP)'), { target: { value: '85000.00' } });
  fireEvent.click(screen.getByLabelText('Credit bureau check'));
  fireEvent.click(screen.getByLabelText('Data processing (Data Privacy Act)'));
  fireEvent.click(screen.getByLabelText('Terms and conditions'));
}

async function redirectTargetOf(): Promise<string> {
  const error: unknown = await NewApplicationPage().then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(nav.RedirectSignal);
  return (error as InstanceType<typeof nav.RedirectSignal>).url;
}

beforeEach(() => {
  getOptions.mockReset();
  submit.mockReset();
  homeMock.mockReset();
  homeMock.mockResolvedValue({ user: { id: 'u-paolo', displayName: 'Paolo Tan', role: 'loan_officer' }, console: 'backoffice', available: [], upcoming: [] });
  nav.redirect.mockClear();
});

describe('New application page for the loan officer', () => {
  it('shows the heading and the form with the applicants and the limits from the API', async () => {
    getOptions.mockResolvedValue(OPTIONS);

    await renderPage();

    expect(screen.getByRole('heading', { level: 1, name: 'New application' })).toBeVisible();
    expect(screen.getByRole('form', { name: 'New application' })).toBeVisible();
    fireEvent.keyDown(screen.getByRole('combobox', { name: 'Applicant' }), { key: 'Enter' });
    expect(screen.getByRole('option', { name: 'Joel Reyes (SYN-0002)' })).toBeInTheDocument();
    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'Escape' });
    expect(screen.getByText('₱20,000.00 to ₱500,000.00')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled();
  });

  it('opens with the header: role and display name as the context line, then the title', async () => {
    getOptions.mockResolvedValue(OPTIONS);

    await renderPage();

    expect(screen.getByText('Loan officer · Paolo Tan')).toBeVisible();
  });

  it('falls back to the role label alone when the session read is refused', async () => {
    getOptions.mockResolvedValue(OPTIONS);
    homeMock.mockRejectedValue(new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Not allowed.'));

    await renderPage();

    expect(screen.getByText('Loan officer')).toBeVisible();
    expect(screen.queryByText(/Paolo Tan/)).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'New application' })).toBeVisible();
  });

  it('leaves the prototype label to the shell: it is not in the page and the page has exactly one main', async () => {
    getOptions.mockResolvedValue(OPTIONS);

    await renderPage();

    expect(screen.queryByText('Prototype: services are simulated')).not.toBeInTheDocument();
    expect(document.querySelectorAll('main')).toHaveLength(1);
  });

  it('puts a fresh server-generated key in the hidden field on every render', async () => {
    getOptions.mockResolvedValue(OPTIONS);
    const key = () => (document.querySelector('input[name="idempotencyKey"]') as HTMLInputElement).value;

    await renderPage();
    const first = key();
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    document.body.innerHTML = '';

    await renderPage();
    expect(key()).not.toBe(first);
  });
});

describe('New application page submit (loan-applications: Double-click on Submit)', () => {
  it('sends one request with the form key for a double click, then one redirect to the case', async () => {
    getOptions.mockResolvedValue(OPTIONS);
    submit.mockResolvedValue({ detail: { id: '9f000000-0000-4000-8000-000000001001' } as ApiClient.SubmitApplicationResult['detail'], replayed: false });
    await renderPage();
    fillValid();
    const key = (document.querySelector('input[name="idempotencyKey"]') as HTMLInputElement).value;

    const button = screen.getByRole('button', { name: 'Submit application' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(await screen.findByText('Redirected to /cases/9f000000-0000-4000-8000-000000001001')).toBeVisible();
    expect(submit).toHaveBeenCalledTimes(1);
    expect(submit.mock.calls[0]![1]).toBe(key);
    expect(nav.redirect).toHaveBeenCalledTimes(1);
  });

  it('sends the same key again when the user submits a second time after a refusal', async () => {
    getOptions.mockResolvedValue(OPTIONS);
    submit.mockRejectedValueOnce(new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.'));
    submit.mockResolvedValueOnce({ detail: { id: '9f000000-0000-4000-8000-000000001001' } as ApiClient.SubmitApplicationResult['detail'], replayed: true });
    await renderPage();
    fillValid();

    fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));
    expect(await screen.findByText(/The service is not reachable\. Try again shortly\./)).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText('Redirected to /cases/9f000000-0000-4000-8000-000000001001')).toBeVisible();
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[1]![1]).toBe(submit.mock.calls[0]![1]);
  });

  it('shows the duplicate message with a link to the open case, and keeps the entered values', async () => {
    const detail = 'Joel Reyes already has an open Personal loan application (APP-1002).';
    getOptions.mockResolvedValue(OPTIONS);
    submit.mockRejectedValue(
      new ApiProblem(409, ProblemCode.DuplicateOpenApplication, detail, { openApplicationId: '9f000000-0000-4000-8000-000000001002' }),
    );
    await renderPage();
    fillValid();

    fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText(detail)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Open the existing application' })).toHaveAttribute('href', '/cases/9f000000-0000-4000-8000-000000001002');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled());
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('150000.00');
  });

  it('shows the API field error next to the amount and keeps the other values', async () => {
    const message = 'Amount must be between ₱20,000.00 and ₱500,000.00.';
    getOptions.mockResolvedValue(OPTIONS);
    submit.mockRejectedValue(
      new ApiProblem(422, ProblemCode.ValidationFailed, 'The request has invalid input.', {
        fieldErrors: [{ field: 'amount', message }],
      }),
    );
    await renderPage();
    fillValid();

    fireEvent.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
  });
});

describe('New application page when the API refuses or cannot answer', () => {
  it('shows the "not allowed" view naming the role and no form for a 403 (Other roles do not get the form)', async () => {
    getOptions.mockRejectedValue(
      new ApiProblem(403, ProblemCode.RoleNotAllowed, 'Your role (Approver) cannot use this. Sign in with an account that has access.'),
    );

    await renderPage();

    expect(screen.getByRole('heading', { name: 'You are not allowed to open this page' })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('Approver');
    expect(screen.queryByRole('form', { name: 'New application' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit application' })).not.toBeInTheDocument();
  });

  it('sends a 401 to the session end', async () => {
    getOptions.mockRejectedValue(new ApiProblem(401, ProblemCode.SessionExpired, 'Your session has expired.'));

    expect(await redirectTargetOf()).toBe('/session/end?reason=expired');
  });

  it('shows the error view with the API message and request id for any other failure, and no form', async () => {
    getOptions.mockRejectedValue(
      new ApiProblem(503, ProblemCode.DependencyUnavailable, 'The service is not reachable. Try again shortly.', { requestId: 'req-7' }),
    );

    await renderPage();

    expect(screen.getByRole('alert')).toHaveTextContent('The service is not reachable. Try again shortly.');
    expect(screen.getByText('req-7')).toBeVisible();
    expect(screen.queryByRole('form', { name: 'New application' })).not.toBeInTheDocument();
  });

  it('lets an unexpected, non-API error reach the error boundary', async () => {
    getOptions.mockRejectedValue(new TypeError('boom'));

    await expect(NewApplicationPage()).rejects.toThrow('boom');
  });
});
