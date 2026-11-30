import {
  type ApplicationFormOptions,
  CONSENT_LABELS,
  CONSENT_TEXTS,
  CONSENT_TYPES,
} from '@whitebank-lending-mvp/core/api';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import {
  type ApplicationFormAction,
  type ApplicationFormState,
  INITIAL_APPLICATION_FORM_STATE,
} from './components/application-form-schema';
import { chooseApplicant } from './choose-applicant';

const MARIA = '11111111-1111-4111-8111-111111111111';
const JOEL = '22222222-2222-4222-8222-222222222222';
const LABELS: Record<string, string> = { [MARIA]: 'Maria Santos (SYN-0001)', [JOEL]: 'Joel Reyes (SYN-0002)' };
const KEY = '33333333-3333-4333-8333-333333333333';
const OPEN_CASE = '44444444-4444-4444-8444-444444444444';

const OPTIONS: ApplicationFormOptions = {
  applicants: [
    { id: MARIA, displayName: 'Maria Santos', customerReference: 'SYN-0001' },
    { id: JOEL, displayName: 'Joel Reyes', customerReference: 'SYN-0002' },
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

const AMOUNT_OUT_OF_LIMIT = 'Amount must be between ₱20,000.00 and ₱500,000.00.';
const DUPLICATE = 'Joel Reyes already has an open Personal loan application (APP-1002).';

function idle(): ApplicationFormAction {
  return vi.fn<ApplicationFormAction>(() => Promise.resolve(INITIAL_APPLICATION_FORM_STATE));
}

function renderForm(action: ApplicationFormAction = idle(), initialState: ApplicationFormState = INITIAL_APPLICATION_FORM_STATE) {
  render(<ApplicationForm options={OPTIONS} idempotencyKey={KEY} action={action} initialState={initialState} />);
  return action;
}

async function fillValid(
  user: ReturnType<typeof userEvent.setup>,
  { applicant = MARIA, amount = '150000.00' }: { applicant?: string; amount?: string } = {},
) {
  await chooseApplicant(user, LABELS[applicant] ?? applicant);
  await user.type(screen.getByLabelText('Loan amount (PHP)'), amount);
  await user.type(screen.getByLabelText('Tenor (months)'), '24');
  await user.type(screen.getByLabelText('Declared monthly income (PHP)'), '85000.00');
  await user.type(screen.getByLabelText('Verified monthly income (PHP)'), '85000.00');
  for (const type of CONSENT_TYPES) {
    await user.click(screen.getByLabelText(CONSENT_LABELS[type]));
  }
}

describe('loan-applications: double-click on Submit (ApplicationForm)', () => {
  it('disables the button while the submission is pending', async () => {
    let finish: (state: ApplicationFormState) => void = () => undefined;
    const action = vi.fn<ApplicationFormAction>(() => new Promise<ApplicationFormState>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(screen.getByRole('button', { name: /Running checks/ })).toBeDisabled());
    await act(() => Promise.resolve(finish(INITIAL_APPLICATION_FORM_STATE)));
  });

  it('calls the action once when Submit is pressed twice quickly', async () => {
    let finish: (state: ApplicationFormState) => void = () => undefined;
    const action = vi.fn<ApplicationFormAction>(() => new Promise<ApplicationFormState>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);

    const button = screen.getByRole('button', { name: 'Submit application' });
    await user.dblClick(button);
    await user.click(button);

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledTimes(1);
    await act(() => Promise.resolve(finish(INITIAL_APPLICATION_FORM_STATE)));
  });

  it('calls the action once when Enter is pressed twice in a field', async () => {
    let finish: (state: ApplicationFormState) => void = () => undefined;
    const action = vi.fn<ApplicationFormAction>(() => new Promise<ApplicationFormState>((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);

    await user.type(screen.getByLabelText('Tenor (months)'), '{Enter}{Enter}');

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(action).toHaveBeenCalledTimes(1);
    await act(() => Promise.resolve(finish(INITIAL_APPLICATION_FORM_STATE)));
  });

  it('sends the same idempotency key the server generated for this form', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const formData = vi.mocked(action).mock.calls[0]?.[1] as FormData;
    expect(formData.get('idempotencyKey')).toBe(KEY);
  });

  it('sends exactly what was entered and the three consents', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const formData = vi.mocked(action).mock.calls[0]?.[1] as FormData;
    expect(formData.get('applicantId')).toBe(MARIA);
    expect(formData.get('amount')).toBe('150000.00');
    expect(formData.get('tenorMonths')).toBe('24');
    expect(formData.get('declaredMonthlyIncome')).toBe('85000.00');
    expect(formData.get('verifiedMonthlyIncome')).toBe('85000.00');
    expect(formData.getAll('consents')).toEqual([...CONSENT_TYPES]);
  });

  it('enables the button again once a refusal comes back', async () => {
    const action = vi.fn<ApplicationFormAction>(() =>
      Promise.resolve({ fieldErrors: [], problem: { message: DUPLICATE }, values: null }),
    );
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(screen.getByText(DUPLICATE)).toBeVisible());
    expect(screen.getByRole('button', { name: 'Submit application' })).toBeEnabled();
  });

  it('does not call the action while the form is invalid', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText('Enter declared monthly income.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });
});

describe('loan-applications: out-of-limit amount in the form (ApplicationForm)', () => {
  it('shows the limit message next to the amount when "600000" is entered and submitted', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user, { amount: '600000' });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    const error = await screen.findByText(AMOUNT_OUT_OF_LIMIT, { selector: '#amount-error' });
    expect(error).toBeVisible();
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAccessibleDescription(new RegExp(AMOUNT_OUT_OF_LIMIT));
    expect(action).not.toHaveBeenCalled();
  });

  it('keeps the other entered values when the amount is refused', async () => {
    const user = userEvent.setup();
    renderForm();
    await fillValid(user, { applicant: JOEL, amount: '600000' });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));
    await screen.findByText(AMOUNT_OUT_OF_LIMIT);

    expect(screen.getByLabelText('Applicant')).toHaveTextContent('Joel Reyes (SYN-0002)');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('600000');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveValue('85000.00');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveValue('85000.00');
    for (const type of CONSENT_TYPES) {
      expect(screen.getByLabelText(CONSENT_LABELS[type])).toBeChecked();
    }
  });

  it('shows the API amount message next to the amount and keeps every value when the action refuses it', async () => {
    const refused: ApplicationFormAction = () =>
      Promise.resolve({
      fieldErrors: [{ field: 'amount', message: AMOUNT_OUT_OF_LIMIT }],
      problem: null,
      values: {
        applicantId: MARIA,
        amount: '600000',
        tenorMonths: '24',
        declaredMonthlyIncome: '85000.00',
        verifiedMonthlyIncome: '85000.00',
        consents: [...CONSENT_TYPES],
      },
    });
    const user = userEvent.setup();
    renderForm(refused);
    await fillValid(user, { amount: '150000.00' });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText(AMOUNT_OUT_OF_LIMIT, { selector: '#amount-error' })).toBeVisible();
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveValue('85000.00');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveValue('85000.00');
    expect(screen.getByLabelText(CONSENT_LABELS.data_processing)).toBeChecked();
  });

  it('shows a refused state handed in at first render with the entered values restored', () => {
    renderForm(idle(), {
      fieldErrors: [{ field: 'amount', message: AMOUNT_OUT_OF_LIMIT }],
      problem: null,
      values: {
        applicantId: JOEL,
        amount: '600000',
        tenorMonths: '12',
        declaredMonthlyIncome: '70000.00',
        verifiedMonthlyIncome: '65000.00',
        consents: ['credit_bureau_check', 'terms_and_conditions'],
      },
    });

    expect(screen.getByText(AMOUNT_OUT_OF_LIMIT, { selector: '#amount-error' })).toBeVisible();
    expect(screen.getByLabelText('Applicant')).toHaveTextContent('Joel Reyes (SYN-0002)');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('600000');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('12');
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveValue('70000.00');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveValue('65000.00');
    expect(screen.getByLabelText(CONSENT_LABELS.credit_bureau_check)).toBeChecked();
    expect(screen.getByLabelText(CONSENT_LABELS.data_processing)).not.toBeChecked();
    expect(screen.getByLabelText(CONSENT_LABELS.terms_and_conditions)).toBeChecked();
  });

  it.each([
    ['19999.99', true],
    ['500000.01', true],
    ['20000.00', false],
    ['500000.00', false],
  ])('treats an amount of "%s" as out of limit: %s', async (amount, refused) => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user, { amount });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    if (refused) {
      expect(await screen.findByText(AMOUNT_OUT_OF_LIMIT, { selector: '#amount-error' })).toBeVisible();
      expect(action).not.toHaveBeenCalled();
    } else {
      await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
      expect(screen.queryByText(AMOUNT_OUT_OF_LIMIT)).not.toBeInTheDocument();
    }
  });

  it.each(['5', '37'])('refuses a tenor of %s months with the tenor message', async (tenor) => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);
    const field = screen.getByLabelText('Tenor (months)');
    await user.clear(field);
    await user.type(field, tenor);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText('Tenor must be 6 to 36 months.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('refuses an amount with three decimals', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user, { amount: '150000.005' });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText(/amount/i, { selector: '#amount-error' })).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('refuses a submission with a consent missing, with the consents message', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);
    await user.click(screen.getByLabelText(CONSENT_LABELS.data_processing));

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText('All three consents are required before submitting.')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('refuses a zero verified income', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user);
    const field = screen.getByLabelText('Verified monthly income (PHP)');
    await user.clear(field);
    await user.type(field, '0.00');

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText(/income/i, { selector: '#verifiedMonthlyIncome-error' })).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });
});

describe('loan-applications: duplicate shown in the form (ApplicationForm)', () => {
  const duplicateState: ApplicationFormState = {
    fieldErrors: [],
    problem: { message: DUPLICATE, openApplicationId: OPEN_CASE },
    values: {
      applicantId: JOEL,
      amount: '150000.00',
      tenorMonths: '24',
      declaredMonthlyIncome: '85000.00',
      verifiedMonthlyIncome: '85000.00',
      consents: [...CONSENT_TYPES],
    },
  };

  it('shows the duplicate message from the state', () => {
    renderForm(idle(), duplicateState);

    expect(screen.getByText(DUPLICATE)).toBeVisible();
  });

  it('links to the open case', () => {
    renderForm(idle(), duplicateState);

    const link = screen.getByRole('link', { name: /existing application/i });

    expect(link).toBeVisible();
    expect(link).toHaveAttribute('href', `/cases/${OPEN_CASE}`);
  });

  it('shows the message inside an alert so it is announced', () => {
    renderForm(idle(), duplicateState);

    expect(within(screen.getByRole('alert')).getByText(DUPLICATE)).toBeVisible();
  });

  it('keeps the values entered for Joel Reyes', () => {
    renderForm(idle(), duplicateState);

    expect(screen.getByLabelText('Applicant')).toHaveTextContent('Joel Reyes (SYN-0002)');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('150000.00');
    expect(screen.getByLabelText('Tenor (months)')).toHaveValue('24');
  });

  it('shows the duplicate and the link after the action refuses a submit', async () => {
    const action = vi.fn<ApplicationFormAction>(() => Promise.resolve(duplicateState));
    const user = userEvent.setup();
    renderForm(action);
    await fillValid(user, { applicant: JOEL });

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByText(DUPLICATE)).toBeVisible();
    expect(screen.getByRole('link', { name: /existing application/i })).toHaveAttribute('href', `/cases/${OPEN_CASE}`);
  });

  it('shows a problem without an open case and offers no link', () => {
    renderForm(idle(), {
      fieldErrors: [],
      problem: { message: 'The service is unavailable. Try again.' },
      values: null,
    });

    expect(screen.getByText('The service is unavailable. Try again.')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('shows no alert and no link on a fresh form', () => {
    renderForm();

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });
});

/**
 * jsdom does no layout, so the 360 px checks are about what the form needs to fit a phone: every
 * control exists and can be operated, and nothing pins a width or stops wrapping.
 */
describe('loan-applications: form at phone width (ApplicationForm)', () => {
  it('renders every field with a label', () => {
    renderForm();

    for (const label of [
      'Applicant',
      'Loan amount (PHP)',
      'Tenor (months)',
      'Declared monthly income (PHP)',
      'Verified monthly income (PHP)',
    ]) {
      expect(screen.getByLabelText(label)).toBeVisible();
    }
  });

  it('renders the three consents, each unchecked and with its text version', () => {
    renderForm();

    const consents = within(screen.getByRole('group', { name: 'Consents' }));

    expect(consents.getAllByRole('checkbox')).toHaveLength(3);
    for (const type of CONSENT_TYPES) {
      const checkbox = consents.getByLabelText(CONSENT_LABELS[type]);
      expect(checkbox).not.toBeChecked();
      expect(consents.getByText(CONSENT_TEXTS[type])).toBeVisible();
      expect(checkbox).toHaveAccessibleDescription(`${CONSENT_TEXTS[type]} Consent text version v1`);
    }
    expect(consents.getAllByText('Consent text version v1')).toHaveLength(3);
  });

  it('renders "Submit application" as an enabled submit button', () => {
    renderForm();

    const button = screen.getByRole('button', { name: 'Submit application' });

    expect(button).toBeVisible();
    expect(button).toBeEnabled();
    expect(button).toHaveAttribute('type', 'submit');
  });

  it('offers the seeded applicants with their SYN- references and the limits as hints', async () => {
    const user = userEvent.setup();
    renderForm();
    await user.click(screen.getByRole('combobox', { name: 'Applicant' }));

    expect(screen.getByRole('option', { name: 'Maria Santos (SYN-0001)' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Joel Reyes (SYN-0002)' })).toBeInTheDocument();
    expect(screen.getByText('₱20,000.00 to ₱500,000.00')).toBeVisible();
    expect(screen.getByText('6 to 36 months')).toBeVisible();
    expect(screen.getByText('Product: Personal loan v1')).toBeVisible();
  });

  it('lets a phone user fill every field, tick the consents and submit', async () => {
    const action = idle();
    const user = userEvent.setup();
    renderForm(action);

    await fillValid(user);
    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
  });

  it('lets each consent be ticked by clicking its label text', async () => {
    const user = userEvent.setup();
    renderForm();

    for (const type of CONSENT_TYPES) {
      await user.click(screen.getByText(CONSENT_LABELS[type]));
      expect(screen.getByLabelText(CONSENT_LABELS[type])).toBeChecked();
    }
  });

  it('shows the number fields with a number keypad hint', () => {
    renderForm();

    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByLabelText('Tenor (months)')).toHaveAttribute('inputmode', 'numeric');
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveAttribute('inputmode', 'decimal');
  });

  const FIXED_WIDTH = /(^|\s)(?:[a-z]+:)*(?:min-w|w)-(?:\[[^\]]+\]|[1-9]\d*(?:\.\d+)?|screen|max|min)(?=\s|$)/;
  const NO_WRAP = /(^|\s)(?:[a-z]+:)*(?:whitespace-nowrap|overflow-x-scroll|overflow-x-auto)(?=\s|$)/;

  it('uses no fixed pixel or rem width on the form or any control', () => {
    renderForm();

    const form = screen.getByRole('form', { name: 'New application' });
    for (const element of [form, ...form.querySelectorAll('*')]) {
      expect(element.getAttribute('class') ?? '').not.toMatch(FIXED_WIDTH);
      // The styled list's hidden native select (aria-hidden, for form submission) is sized by the library to be invisible.
      if (element.closest('[aria-hidden="true"]')) continue;
      expect(element.getAttribute('style') ?? '').not.toMatch(/(^|;|\s)(min-)?width\s*:/);
    }
  });

  it('stops long text wrapping nowhere and adds no horizontal scroll container', () => {
    renderForm();

    const form = screen.getByRole('form', { name: 'New application' });
    for (const element of [form, ...form.querySelectorAll('*')]) {
      expect(element.getAttribute('class') ?? '').not.toMatch(NO_WRAP);
    }
  });

  it('fills the width it has instead of a fixed one', () => {
    renderForm();

    expect(screen.getByRole('form', { name: 'New application' })).toHaveClass('w-full');
  });

  it('stacks the paired fields in one column and splits them only from the "sm" breakpoint up', () => {
    renderForm();

    const pair = screen.getByLabelText('Loan amount (PHP)').closest('div')?.parentElement;
    const incomePair = screen.getByLabelText('Declared monthly income (PHP)').closest('div')?.parentElement;

    for (const grid of [pair, incomePair]) {
      expect(grid).toHaveClass('grid', 'sm:grid-cols-2');
      expect(grid?.className).not.toMatch(/(^|\s)grid-cols-[2-9]/);
    }
  });

  it('lets each field shrink below its content so it cannot push the page wider', () => {
    renderForm();

    for (const label of ['Loan amount (PHP)', 'Tenor (months)', 'Declared monthly income (PHP)', 'Verified monthly income (PHP)']) {
      expect(screen.getByLabelText(label).closest('div')).toHaveClass('min-w-0');
    }
    expect(screen.getByLabelText('Applicant')).toHaveClass('w-full', 'min-w-0');
    expect(screen.getByRole('group', { name: 'Consents' })).toHaveClass('min-w-0');
  });

  it('draws the Consents heading inside the card, not notched into its border, and keeps the group name', () => {
    renderForm();

    const group = screen.getByRole('group', { name: 'Consents' });
    const legend = group.querySelector('legend');
    expect(legend).toHaveTextContent('Consents');
    expect(legend).toHaveClass('float-left', 'w-full', 'p-0');
    expect(legend).not.toHaveClass('px-2');
    expect(legend?.nextElementSibling).toHaveAttribute('id', 'consents-intro');
  });

  it('lets a long consent label wrap beside its checkbox', () => {
    renderForm();

    const checkbox = screen.getByLabelText(CONSENT_LABELS.data_processing);

    expect(checkbox).toHaveClass('shrink-0');
    expect(checkbox.parentElement?.querySelector('div')).toHaveClass('min-w-0');
  });

  it('wraps a long refusal message inside the form', () => {
    renderForm(idle(), {
      fieldErrors: [],
      problem: { message: `${'Unbroken'.repeat(30)} refusal.`, openApplicationId: OPEN_CASE },
      values: null,
    });

    expect(screen.getByRole('alert')).toBeVisible();
    expect(screen.getByRole('alert').className).not.toMatch(FIXED_WIDTH);
  });
});
