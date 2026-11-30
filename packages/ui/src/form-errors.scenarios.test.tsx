import {
  type ApplicationFormOptions,
  CONSENT_LABELS,
  CONSENT_TYPES,
  INPUT_MESSAGES,
} from '@whitebank-lending-mvp/core/api';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { SignInForm } from './components/sign-in-form';
import { chooseApplicant } from './choose-applicant';

// console-ux "Form errors are tied to their fields and announced politely": the Scenarios of the requirement,
// tried with boundaries, one and many fields, a server-side refusal and a correction. form-errors.test.tsx has the
// two headline Scenarios; these look for what they leave out.

const MARIA = '11111111-1111-4111-8111-111111111111';
const MARIA_LABEL = 'Maria Santos (SYN-0001)';
const KEY = '33333333-3333-4333-8333-333333333333';

const OPTIONS: ApplicationFormOptions = {
  applicants: [{ id: MARIA, displayName: 'Maria Santos', customerReference: 'SYN-0001' }],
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

type User = ReturnType<typeof userEvent.setup>;

function renderApplicationForm(initialState = INITIAL_APPLICATION_FORM_STATE) {
  const action = vi.fn().mockResolvedValue(INITIAL_APPLICATION_FORM_STATE);
  render(<ApplicationForm options={OPTIONS} idempotencyKey={KEY} action={action} initialState={initialState} />);
  return action;
}

interface Entries {
  readonly amount?: string;
  readonly tenor?: string;
}

async function fill(user: User, { amount = '150000.00', tenor = '24' }: Entries = {}) {
  await chooseApplicant(user, MARIA_LABEL);
  if (amount !== '') {
    await user.type(screen.getByLabelText('Loan amount (PHP)'), amount);
  }
  if (tenor !== '') {
    await user.type(screen.getByLabelText('Tenor (months)'), tenor);
  }
  await user.type(screen.getByLabelText('Declared monthly income (PHP)'), '85000.00');
  await user.type(screen.getByLabelText('Verified monthly income (PHP)'), '85000.00');
  for (const type of CONSENT_TYPES) {
    await user.click(screen.getByLabelText(CONSENT_LABELS[type]));
  }
}

const submitApplication = (user: User) => user.click(screen.getByRole('button', { name: 'Submit application' }));

/** The ids a field points to with aria-describedby, as the elements they name. */
function describingElements(field: HTMLElement): HTMLElement[] {
  return (field.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((id) => id !== '')
    .map((id) => document.getElementById(id))
    .filter((element): element is HTMLElement => element !== null);
}

describe('console-ux: Application form sent with missing fields (adversarial)', () => {
  it('sent completely empty: every required field is marked invalid and the status counts them all', async () => {
    const user = userEvent.setup();
    const action = renderApplicationForm();

    await submitApplication(user);

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent(/^6 fields need attention\.$/);
    for (const label of ['Applicant', 'Loan amount (PHP)', 'Tenor (months)', 'Declared monthly income (PHP)', 'Verified monthly income (PHP)']) {
      expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
    }
    expect(document.getElementById('consents-error')).toBeVisible();
    expect(action).not.toHaveBeenCalled();
  });

  it('puts exactly one live region on the page, polite, which holds the one status sentence', async () => {
    const user = userEvent.setup();
    renderApplicationForm();

    await submitApplication(user);

    await screen.findByRole('status');
    const live = document.querySelectorAll('[aria-live]');
    expect(live).toHaveLength(1);
    expect(live[0]).toHaveAttribute('aria-live', 'polite');
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(live[0]).toContainElement(screen.getByRole('status'));
  });

  it('shows each field message in the same group as its field, not elsewhere on the page', async () => {
    const user = userEvent.setup();
    renderApplicationForm();
    await fill(user, { amount: '', tenor: '' });

    await submitApplication(user);

    for (const [label, id] of [
      ['Loan amount (PHP)', 'amount-error'],
      ['Tenor (months)', 'tenorMonths-error'],
    ] as const) {
      const field = await screen.findByLabelText(label);
      const message = document.getElementById(id);
      expect(message?.parentElement).toContainElement(field);
    }
  });

  it('adds no role="alert" for any number of invalid fields', async () => {
    const user = userEvent.setup();
    renderApplicationForm();

    await submitApplication(user);

    await screen.findByRole('status');
    expect(screen.queryAllByRole('alert')).toHaveLength(0);
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
  });

  it.each([
    ['one under the minimum', '19999.99', INPUT_MESSAGES.amountOutOfRange('20000.00', '500000.00')],
    ['one over the maximum', '500000.01', INPUT_MESSAGES.amountOutOfRange('20000.00', '500000.00')],
    ['three decimals', '25000.123', INPUT_MESSAGES.amountInvalid],
    ['an exponent', '1e5', INPUT_MESSAGES.amountInvalid],
    ['letters', 'abc', INPUT_MESSAGES.amountInvalid],
  ])('amount %s is marked invalid, described by its own message, and counted as one field', async (_name, amount, expected) => {
    const user = userEvent.setup();
    const action = renderApplicationForm();
    await fill(user, { amount });

    await submitApplication(user);

    const field = await screen.findByLabelText('Loan amount (PHP)');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(describingElements(field).map((element) => element.textContent)).toContain(expected);
    expect(screen.getByRole('status')).toHaveTextContent(/^1 field needs attention\.$/);
    expect(action).not.toHaveBeenCalled();
  });

  it.each([
    ['one under the minimum', '5', INPUT_MESSAGES.tenorOutOfRange(6, 36)],
    ['one over the maximum', '37', INPUT_MESSAGES.tenorOutOfRange(6, 36)],
    ['a fraction', '6.5', INPUT_MESSAGES.tenorInvalid],
    ['a negative number', '-6', INPUT_MESSAGES.tenorInvalid],
  ])('tenor %s is marked invalid, described by its own message, and counted as one field', async (_name, tenor, expected) => {
    const user = userEvent.setup();
    const action = renderApplicationForm();
    await fill(user, { tenor });

    await submitApplication(user);

    const field = await screen.findByLabelText('Tenor (months)');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(describingElements(field).map((element) => element.textContent)).toContain(expected);
    expect(screen.getByRole('status')).toHaveTextContent(/^1 field needs attention\.$/);
    expect(action).not.toHaveBeenCalled();
  });

  it.each([
    ['the minimum amount and tenor', '20000.00', '6'],
    ['the maximum amount and tenor', '500000.00', '36'],
  ])('%s are accepted: no field is marked invalid and the form is sent', async (_name, amount, tenor) => {
    const user = userEvent.setup();
    const action = renderApplicationForm();
    await fill(user, { amount, tenor });

    await submitApplication(user);

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
    expect(screen.queryByText(/need(s)? attention/)).not.toBeInTheDocument();
  });

  it('keeps what was typed in the valid fields when others are invalid', async () => {
    const user = userEvent.setup();
    renderApplicationForm();
    await fill(user, { amount: '', tenor: '' });

    await submitApplication(user);

    await screen.findByRole('status');
    expect(screen.getByLabelText('Applicant')).toHaveTextContent(MARIA_LABEL);
    expect(screen.getByLabelText('Declared monthly income (PHP)')).toHaveValue('85000.00');
    expect(screen.getByLabelText('Verified monthly income (PHP)')).toHaveValue('85000.00');
    for (const type of CONSENT_TYPES) {
      expect(screen.getByLabelText(CONSENT_LABELS[type])).toBeChecked();
    }
  });

  it('keeps an invalid entry as typed so it can be corrected', async () => {
    const user = userEvent.setup();
    renderApplicationForm();
    await fill(user, { amount: '19999.99' });

    await submitApplication(user);

    await screen.findByRole('status');
    expect(screen.getByLabelText('Loan amount (PHP)')).toHaveValue('19999.99');
  });

  it('counts down as fields are fixed, and clears the sentence and the markers once none is left', async () => {
    const user = userEvent.setup();
    const action = renderApplicationForm();
    await fill(user, { amount: '', tenor: '' });
    await submitApplication(user);
    expect(await screen.findByRole('status')).toHaveTextContent('2 fields need attention.');

    await user.type(screen.getByLabelText('Loan amount (PHP)'), '150000.00');
    await submitApplication(user);
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(/^1 field needs attention\.$/));
    expect(screen.getByLabelText('Loan amount (PHP)')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Loan amount (PHP)').getAttribute('aria-describedby') ?? '').not.toContain('amount-error');

    await user.type(screen.getByLabelText('Tenor (months)'), '24');
    await submitApplication(user);

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    // The "Running checks" status stays up until the action settles, so wait for it.
    await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
    expect(document.getElementById('amount-error')).toBeNull();
  });

  it('marks a field the server refused, points to its message, and counts it; a field name the form does not have is ignored', async () => {
    renderApplicationForm({
      fieldErrors: [
        { field: 'tenorMonths', message: 'Tenor must be 6 to 36 months.' },
        { field: 'notAField', message: 'Should never be shown.' },
      ],
      problem: null,
      values: {
        applicantId: MARIA,
        amount: '150000.00',
        tenorMonths: '40',
        declaredMonthlyIncome: '85000.00',
        verifiedMonthlyIncome: '85000.00',
        consents: [...CONSENT_TYPES],
      },
    });

    const field = await screen.findByLabelText('Tenor (months)');

    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(describingElements(field).map((element) => element.textContent)).toContain('Tenor must be 6 to 36 months.');
    expect(field).toHaveValue('40');
    expect(screen.getByRole('status')).toHaveTextContent(/^1 field needs attention\.$/);
    expect(screen.queryByText('Should never be shown.')).not.toBeInTheDocument();
    expect(document.getElementById('tenorMonths-error')).not.toHaveAttribute('role');
  });
});

describe('console-ux: Sign-in sent empty (adversarial)', () => {
  const signIn = (user: User) => user.click(screen.getByRole('button', { name: 'Sign in' }));

  it('with only the password empty, marks the password alone and says "1 field needs attention."', async () => {
    const user = userEvent.setup();
    const action = vi.fn();
    render(<SignInForm title="Staff console" action={action} />);
    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');

    await signIn(user);

    expect(await screen.findByRole('status')).toHaveTextContent(/^1 field needs attention\.$/);
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Password')).toHaveAttribute('aria-describedby', 'password-error');
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Email')).not.toHaveAttribute('aria-describedby');
    expect(action).not.toHaveBeenCalled();
  });

  it.each(['not-an-email', '   ', 'a@b'])('an email of %j is marked invalid with its own message and is not sent', async (email) => {
    const user = userEvent.setup();
    const action = vi.fn();
    render(<SignInForm title="Staff console" action={action} />);
    await user.type(screen.getByLabelText('Email'), email);
    await user.type(screen.getByLabelText('Password'), 'a-synthetic-password');

    await signIn(user);

    const field = await screen.findByLabelText('Email');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(document.getElementById('email-error')?.textContent?.length).toBeGreaterThan(0);
    expect(screen.getByRole('status')).toHaveTextContent(/^1 field needs attention\.$/);
    expect(action).not.toHaveBeenCalled();
  });

  it('adds no role="alert" and keeps one polite live region when both fields are empty', async () => {
    const user = userEvent.setup();
    render(<SignInForm title="Staff console" action={vi.fn()} />);

    await signIn(user);

    await screen.findByRole('status');
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(0);
    const live = document.querySelectorAll('[aria-live]');
    expect(live).toHaveLength(1);
    expect(live[0]).toHaveAttribute('aria-live', 'polite');
  });

  it('clears the sentence and the markers once both fields are filled, and sends the entries', async () => {
    const user = userEvent.setup();
    const action = vi.fn().mockResolvedValue(undefined);
    render(<SignInForm title="Staff console" action={action} />);
    await signIn(user);
    expect(await screen.findByRole('status')).toHaveTextContent('2 fields need attention.');

    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');
    await user.type(screen.getByLabelText('Password'), 'a-synthetic-password');
    await signIn(user);

    await waitFor(() => expect(action).toHaveBeenCalledWith({ email: 'paolo.tan@whitebank.test', password: 'a-synthetic-password' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[aria-invalid="true"]')).toHaveLength(0);
  });

  it('ties a refusal the server returns for the password to that field, counts it, and keeps the API message as the one alert', async () => {
    const user = userEvent.setup();
    const action = vi.fn().mockResolvedValue({
      ok: false,
      message: 'Check the highlighted field.',
      fieldErrors: [{ field: 'password', message: 'The password is too long.' }],
    });
    render(<SignInForm title="Staff console" action={action} />);
    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');
    await user.type(screen.getByLabelText('Password'), 'a-synthetic-password');

    await signIn(user);

    const field = await screen.findByLabelText('Password');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));
    expect(field).toHaveAttribute('aria-describedby', 'password-error');
    expect(document.getElementById('password-error')).toHaveTextContent('The password is too long.');
    expect(document.getElementById('password-error')).not.toHaveAttribute('role');
    expect(screen.getByRole('status')).toHaveTextContent(/^1 field needs attention\.$/);
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('ignores a server field error for a field the form does not have', async () => {
    const user = userEvent.setup();
    const action = vi.fn().mockResolvedValue({
      ok: false,
      message: 'Sign-in failed.',
      fieldErrors: [{ field: 'token', message: 'Should never be shown.' }],
    });
    render(<SignInForm title="Staff console" action={action} />);
    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');
    await user.type(screen.getByLabelText('Password'), 'a-synthetic-password');

    await signIn(user);

    expect(await screen.findByText('Sign-in failed.')).toBeVisible();
    expect(screen.queryByText('Should never be shown.')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});
