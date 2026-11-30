import {
  type ApplicationFormOptions,
  CONSENT_LABELS,
  CONSENT_TYPES,
} from '@whitebank-lending-mvp/core/api';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { SignInForm } from './components/sign-in-form';
import { chooseApplicant } from './choose-applicant';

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

function renderApplicationForm() {
  const action = vi.fn().mockResolvedValue(INITIAL_APPLICATION_FORM_STATE);
  render(<ApplicationForm options={OPTIONS} idempotencyKey={KEY} action={action} initialState={INITIAL_APPLICATION_FORM_STATE} />);
  return action;
}

async function fillAllBut(user: ReturnType<typeof userEvent.setup>, skip: readonly ('amount' | 'tenor')[]) {
  await chooseApplicant(user, MARIA_LABEL);
  if (!skip.includes('amount')) {
    await user.type(screen.getByLabelText('Loan amount (PHP)'), '150000.00');
  }
  if (!skip.includes('tenor')) {
    await user.type(screen.getByLabelText('Tenor (months)'), '24');
  }
  await user.type(screen.getByLabelText('Declared monthly income (PHP)'), '85000.00');
  await user.type(screen.getByLabelText('Verified monthly income (PHP)'), '85000.00');
  for (const type of CONSENT_TYPES) {
    await user.click(screen.getByLabelText(CONSENT_LABELS[type]));
  }
}

describe('console-ux: Application form sent with missing fields', () => {
  it('marks the amount and the tenor invalid, describes each by its message, and says "2 fields need attention."', async () => {
    const user = userEvent.setup();
    const action = renderApplicationForm();
    await fillAllBut(user, ['amount', 'tenor']);
    // The live region is in the page before anything is wrong, and says nothing.
    expect(document.querySelector('form [aria-live="polite"]')).toBeEmptyDOMElement();

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    const amount = await screen.findByLabelText('Loan amount (PHP)');
    const tenor = screen.getByLabelText('Tenor (months)');
    for (const [field, id] of [
      [amount, 'amount-error'],
      [tenor, 'tenorMonths-error'],
    ] as const) {
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field.getAttribute('aria-describedby')?.split(' ')).toContain(id);
      const message = document.getElementById(id);
      expect(message).toBeVisible();
      expect(message).not.toHaveAttribute('role');
    }
    expect(screen.getByLabelText('Applicant')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByRole('status')).toHaveTextContent('2 fields need attention.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });

  it('says "1 field needs attention." for one field', async () => {
    const user = userEvent.setup();
    renderApplicationForm();
    await fillAllBut(user, ['tenor']);

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    expect(await screen.findByRole('status')).toHaveTextContent('1 field needs attention.');
  });
});

describe('console-ux: Sign-in sent empty', () => {
  it('marks the email and the password invalid, describes each by its message, and says "2 fields need attention."', async () => {
    const user = userEvent.setup();
    const action = vi.fn();
    render(<SignInForm title="Staff console" action={action} />);
    expect(document.querySelector('form [aria-live="polite"]')).toBeEmptyDOMElement();

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    for (const [label, id] of [
      ['Email', 'email-error'],
      ['Password', 'password-error'],
    ] as const) {
      const field = await screen.findByLabelText(label);
      expect(field).toHaveAttribute('aria-invalid', 'true');
      expect(field).toHaveAttribute('aria-describedby', id);
      const message = document.getElementById(id);
      expect(message).toBeVisible();
      expect(message).not.toHaveAttribute('role');
    }
    expect(screen.getByRole('status')).toHaveTextContent('2 fields need attention.');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(action).not.toHaveBeenCalled();
  });

  it('keeps what was typed in the other field', async () => {
    const user = userEvent.setup();
    render(<SignInForm title="Staff console" action={vi.fn()} />);
    await user.type(screen.getByLabelText('Email'), 'paolo.tan@whitebank.test');

    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('status')).toHaveTextContent('1 field needs attention.');
    expect(screen.getByLabelText('Email')).toHaveValue('paolo.tan@whitebank.test');
  });
});
