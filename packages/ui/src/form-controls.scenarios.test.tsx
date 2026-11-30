import type { ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { Select } from './primitives/select';

// console-ux "Form controls look and behave the same on every form", from the application form's side. The
// recommendation form's side is in the backoffice review panel tests.

afterEach(cleanup);

const OPTIONS: ApplicationFormOptions = {
  applicants: [{ id: '11111111-1111-4111-8111-111111111111', displayName: 'Maria Santos', customerReference: 'SYN-0001' }],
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

function renderForm() {
  return render(
    <ApplicationForm
      options={OPTIONS}
      idempotencyKey="33333333-3333-4333-8333-333333333333"
      action={vi.fn()}
      initialState={INITIAL_APPLICATION_FORM_STATE}
    />,
  );
}

describe('Same invalid select on two forms', () => {
  it('shows the applicant select with the shared field class, the invalid state and its message directly below', async () => {
    renderForm();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Submit application' }));

    const applicant = await screen.findByLabelText('Applicant');
    const shared = render(<Select aria-invalid="true" aria-label="shared" />).getByLabelText('shared');
    expect(applicant).toHaveAttribute('aria-invalid', 'true');
    // The styled list's trigger is a button with the shared field class plus its own layout classes.
    expect(applicant.className).toContain(shared.className);
    // Radix puts a hidden native select (aria-hidden) straight after the trigger; the message follows it.
    const message = document.getElementById('applicantId-error');
    expect(applicant.nextElementSibling).toHaveAttribute('aria-hidden', 'true');
    expect(message?.previousElementSibling).toBe(applicant.nextElementSibling);
    expect(applicant).toHaveAccessibleDescription(message?.textContent ?? '');
  });
});

describe('Fieldsets fill their card', () => {
  it('makes the consents fieldset fill the form', () => {
    renderForm();

    expect(screen.getByRole('group', { name: 'Consents' })).toHaveClass('w-full', 'min-w-0');
  });
});
