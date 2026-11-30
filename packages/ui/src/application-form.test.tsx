import { CONSENT_TEXTS, CONSENT_TYPES, type ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import {
  type ApplicationFormState,
  applicationFormValuesFromFormData,
  buildApplicationFormSchema,
  INITIAL_APPLICATION_FORM_STATE,
} from './components/application-form-schema';
import { chooseApplicant } from './choose-applicant';

const OPTIONS: ApplicationFormOptions = {
  applicants: [
    { id: '11111111-1111-4111-8111-111111111111', displayName: 'Maria Santos', customerReference: 'SYN-0001' },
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
const KEY = '33333333-3333-4333-8333-333333333333';
const MARIA = OPTIONS.applicants[0]!.id;
const MARIA_LABEL = 'Maria Santos (SYN-0001)';

function renderForm(action = vi.fn<(state: ApplicationFormState, formData: FormData) => Promise<ApplicationFormState>>(), initialState = INITIAL_APPLICATION_FORM_STATE) {
  render(<ApplicationForm options={OPTIONS} idempotencyKey={KEY} action={action} initialState={initialState} />);
  return action;
}

async function fillValid(overrides: { amount?: string } = {}) {
  const user = userEvent.setup();
  await chooseApplicant(user, MARIA_LABEL);
  await user.type(screen.getByLabelText('Loan amount (PHP)'), overrides.amount ?? '150000.00');
  await user.type(screen.getByLabelText('Tenor (months)'), '24');
  await user.type(screen.getByLabelText('Declared monthly income (PHP)'), '85000.00');
  await user.type(screen.getByLabelText('Verified monthly income (PHP)'), '85000.00');
  await user.click(screen.getByLabelText('Credit bureau check'));
  await user.click(screen.getByLabelText('Data processing (Data Privacy Act)'));
  await user.click(screen.getByLabelText('Terms and conditions'));
  return user;
}

describe('ApplicationForm', () => {
  it('shows the applicants, the limits, the three consents with their text versions and the submit button', async () => {
    renderForm();
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Applicant' }));

    expect(screen.getByRole('option', { name: 'Maria Santos (SYN-0001)' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.getByText('₱20,000.00 to ₱500,000.00')).toBeVisible();
    expect(screen.getByText('6 to 36 months')).toBeVisible();
    expect(screen.getByLabelText('Credit bureau check')).not.toBeChecked();
    expect(screen.getAllByText('Consent text version v1')).toHaveLength(3);
    for (const type of CONSENT_TYPES) {
      expect(screen.getByText(CONSENT_TEXTS[type])).toBeVisible();
    }
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled();
  });

  it('sends the idempotency key and the entered values to the action', async () => {
    const action = renderForm(vi.fn().mockResolvedValue(INITIAL_APPLICATION_FORM_STATE));
    const user = await fillValid();

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const formData = action.mock.calls[0]![1];
    expect(formData.get('idempotencyKey')).toBe(KEY);
    expect(applicationFormValuesFromFormData(formData)).toEqual({
      applicantId: MARIA,
      amount: '150000.00',
      tenorMonths: '24',
      declaredMonthlyIncome: '85000.00',
      verifiedMonthlyIncome: '85000.00',
      consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
    });
  });

  it('refuses an out-of-limit amount in the browser without calling the action', async () => {
    const action = renderForm();
    const user = await fillValid({ amount: '600000' });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText('Amount must be between ₱20,000.00 and ₱500,000.00.')).toBeVisible();
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('600000');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
    expect(action).not.toHaveBeenCalled();
  });

  it('lists every missing field and the missing consents on an empty submit', async () => {
    const action = renderForm();
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText('Choose an applicant.')).toBeVisible();
    expect(screen.getByText('Enter the loan amount.')).toBeVisible();
    expect(screen.getByText('Enter the tenor in months.')).toBeVisible();
    expect(screen.getByText('Enter declared monthly income.')).toBeVisible();
    expect(screen.getByText('Enter verified monthly income.')).toBeVisible();
    expect(screen.getByText('All three consents are required before submitting.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('shows the action state: field errors next to their fields, and the entered values kept', () => {
    renderForm(undefined, {
      fieldErrors: [{ field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' }],
      problem: { message: 'Some fields are invalid. Correct them and try again.' },
      values: {
        applicantId: MARIA,
        amount: '600000',
        tenorMonths: '24',
        declaredMonthlyIncome: '85000.00',
        verifiedMonthlyIncome: '85000.00',
        consents: ['credit_bureau_check'],
      },
    });

    expect(screen.getByText('Amount must be between ₱20,000.00 and ₱500,000.00.')).toBeVisible();
    expect(screen.getAllByRole('alert').map((alert) => alert.textContent)).toContain(
      'Some fields are invalid. Correct them and try again.',
    );
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('600000');
    expect(screen.getByLabelText('Applicant')).toHaveTextContent(MARIA_LABEL);
    expect(screen.getByLabelText('Credit bureau check')).toBeChecked();
    expect(screen.getByLabelText('Terms and conditions')).not.toBeChecked();
  });

  it('moves focus to the first invalid field and says how many fields to fix when the action returns field errors', async () => {
    renderForm(undefined, {
      fieldErrors: [
        { field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' },
        { field: 'tenorMonths', message: 'Tenor must be 6 to 36 months.' },
      ],
      problem: null,
      values: {
        applicantId: MARIA,
        amount: '600000',
        tenorMonths: '60',
        declaredMonthlyIncome: '85000.00',
        verifiedMonthlyIncome: '85000.00',
        consents: [],
      },
    });

    await waitFor(() => expect(screen.getByLabelText('Loan amount (PHP)')).toHaveFocus());
    expect(screen.getByRole('alert')).toHaveTextContent('Fix the 2 highlighted fields.');
  });

  it('uses the singular for one highlighted field and counts only fields the form shows', () => {
    renderForm(undefined, {
      fieldErrors: [
        { field: 'amount', message: 'Amount must be between ₱20,000.00 and ₱500,000.00.' },
        { field: 'idempotencyKey', message: 'Not a field of this form.' },
      ],
      problem: null,
      values: null,
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Fix the 1 highlighted field.');
  });

  it('shows no count alert when there are no field errors', () => {
    renderForm();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('makes each consent label a full-row target at least the touch height', () => {
    renderForm();

    const row = screen.getByLabelText('Credit bureau check').parentElement as HTMLElement;
    expect(row).toHaveClass('min-h-touch', 'relative');
    expect(screen.getByText('Credit bureau check')).toHaveClass('after:absolute', 'after:inset-0');
  });

  it('shows a duplicate as a form-level alert with a link to the open case', () => {
    renderForm(undefined, {
      fieldErrors: [],
      problem: { message: 'Joel Reyes already has an open Personal loan application (APP-1002).', openApplicationId: 'case-1002' },
      values: null,
    });

    expect(screen.getByRole('alert')).toHaveTextContent('Joel Reyes already has an open Personal loan application (APP-1002).');
    expect(screen.getByRole('link', { name: 'Open the existing application' })).toHaveAttribute('href', '/cases/case-1002');
  });

  it('disables the button and says "Running checks…" while pending, and sends one request for a double click', async () => {
    const action = renderForm(vi.fn().mockReturnValue(new Promise<ApplicationFormState>(() => undefined)));
    const user = await fillValid();

    const button = screen.getByRole('button', { name: 'Submit application' });
    await user.dblClick(button);

    expect(await screen.findByRole('button', { name: 'Running checks…' })).toBeDisabled();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('marks the form busy and announces the wait politely while pending, and neither before', async () => {
    renderForm(vi.fn().mockReturnValue(new Promise<ApplicationFormState>(() => undefined)));
    expect(screen.getByRole('form', { name: 'New application' })).toHaveAttribute('aria-busy', 'false');
    expect(screen.queryByText('Running checks, this can take a few seconds.')).not.toBeInTheDocument();
    const user = await fillValid();

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Running checks, this can take a few seconds.');
    expect(screen.getByRole('form', { name: 'New application' })).toHaveAttribute('aria-busy', 'true');
  });
});

describe('buildApplicationFormSchema', () => {
  const schema = buildApplicationFormSchema(OPTIONS);
  const valid = {
    applicantId: MARIA,
    amount: '150000.00',
    tenorMonths: '24',
    declaredMonthlyIncome: '85000.00',
    verifiedMonthlyIncome: '85000.00',
    consents: ['credit_bureau_check', 'data_processing', 'terms_and_conditions'],
  };

  function firstMessage(overrides: Record<string, unknown>, field: string): string | undefined {
    const result = schema.safeParse({ ...valid, ...overrides });
    return result.success ? undefined : result.error.issues.find((issue) => issue.path[0] === field)?.message;
  }

  it('accepts a valid submission and amounts on the limits', () => {
    expect(schema.safeParse(valid).success).toBe(true);
    expect(schema.safeParse({ ...valid, amount: '20000.00' }).success).toBe(true);
    expect(schema.safeParse({ ...valid, amount: '500000.00' }).success).toBe(true);
    expect(schema.safeParse({ ...valid, amount: '500000' }).success).toBe(true);
  });

  it('refuses amounts just outside the limits, compared exactly', () => {
    const message = 'Amount must be between ₱20,000.00 and ₱500,000.00.';
    expect(firstMessage({ amount: '19999.99' }, 'amount')).toBe(message);
    expect(firstMessage({ amount: '500000.01' }, 'amount')).toBe(message);
  });

  it('refuses an amount with three decimals or letters', () => {
    expect(firstMessage({ amount: '150000.005' }, 'amount')).toBe('Enter the amount in pesos with at most two decimal places.');
    expect(firstMessage({ amount: '15o000' }, 'amount')).toBe('Enter the amount in pesos with at most two decimal places.');
  });

  it('refuses a tenor outside the limits or not whole', () => {
    expect(firstMessage({ tenorMonths: '5' }, 'tenorMonths')).toBe('Tenor must be 6 to 36 months.');
    expect(firstMessage({ tenorMonths: '37' }, 'tenorMonths')).toBe('Tenor must be 6 to 36 months.');
    expect(firstMessage({ tenorMonths: '12.5' }, 'tenorMonths')).toBe('Enter the tenor as a whole number of months.');
  });

  it('refuses zero income and income above the maximum', () => {
    const message = 'Enter monthly income above zero, up to ₱10,000,000.00, with at most two decimal places.';
    expect(firstMessage({ verifiedMonthlyIncome: '0.00' }, 'verifiedMonthlyIncome')).toBe(message);
    expect(firstMessage({ declaredMonthlyIncome: '10000000.01' }, 'declaredMonthlyIncome')).toBe(message);
    expect(schema.safeParse({ ...valid, declaredMonthlyIncome: '10000000.00' }).success).toBe(true);
  });

  it('refuses an applicant that is not listed and fewer than three consents', () => {
    expect(firstMessage({ applicantId: 'someone-else' }, 'applicantId')).toBe('Choose one of the listed applicants.');
    expect(firstMessage({ consents: ['credit_bureau_check', 'terms_and_conditions'] }, 'consents')).toBe(
      'All three consents are required before submitting.',
    );
  });
});
