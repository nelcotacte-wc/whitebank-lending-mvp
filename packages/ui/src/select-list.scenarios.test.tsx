import { type ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { chooseApplicant } from './choose-applicant';

// loan-applications "The applicant is chosen from a styled list".

const MARIA = '11111111-1111-4111-8111-111111111111';
const JOEL = '22222222-2222-4222-8222-222222222222';
const MARIA_LABEL = 'Maria Santos (SYN-0001)';
const JOEL_LABEL = 'Joel Reyes (SYN-0002)';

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

function renderForm(action = vi.fn().mockResolvedValue(INITIAL_APPLICATION_FORM_STATE)) {
  render(<ApplicationForm options={OPTIONS} idempotencyKey="33333333-3333-4333-8333-333333333333" action={action} initialState={INITIAL_APPLICATION_FORM_STATE} />);
  return action;
}

const trigger = () => screen.getByRole('combobox', { name: 'Applicant' });

describe('loan-applications: the applicant is chosen from a styled list', () => {
  it('names the trigger by its label and shows the placeholder and hint', () => {
    renderForm();

    expect(trigger()).toHaveTextContent('Choose an applicant');
    expect(trigger()).toHaveAttribute('aria-required', 'true');
    expect(screen.getByText('Seeded synthetic applicants only.')).toBeVisible();
  });

  it('opens by click and lists one option per applicant', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(trigger());

    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual([MARIA_LABEL, JOEL_LABEL]);
  });

  it.each(['{Enter}', ' ', '{ArrowDown}'])('opens from the keyboard with %j on the trigger', async (key) => {
    const user = userEvent.setup();
    renderForm();
    trigger().focus();

    await user.keyboard(key);

    expect(await screen.findByRole('listbox')).toBeVisible();
  });

  it('moves with the arrow keys, chooses with Enter and shows the choice in the field', async () => {
    const user = userEvent.setup();
    renderForm();
    trigger().focus();

    await user.keyboard('{Enter}{ArrowDown}{Enter}');

    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(trigger()).toHaveTextContent(/SYN-000\d/);
    expect(trigger()).not.toHaveTextContent('Choose an applicant');
  });

  it('closes with Escape and leaves the choice unchanged', async () => {
    const user = userEvent.setup();
    renderForm();
    await chooseApplicant(user, JOEL_LABEL);

    await user.click(trigger());
    await user.keyboard('{ArrowDown}{Escape}');

    await waitFor(() => expect(screen.queryByRole('listbox')).not.toBeInTheDocument());
    expect(trigger()).toHaveTextContent(JOEL_LABEL);
  });

  it('marks the field invalid, ties its message to it and leaves the hint out when nothing is chosen', async () => {
    const user = userEvent.setup();
    renderForm();

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(trigger()).toHaveAttribute('aria-invalid', 'true'));
    expect(trigger()).toHaveAccessibleDescription(document.getElementById('applicantId-error')?.textContent ?? '');
    expect(screen.queryByText('Seeded synthetic applicants only.')).not.toBeInTheDocument();
  });

  it('submits the chosen applicant id', async () => {
    const user = userEvent.setup();
    const action = renderForm();
    await chooseApplicant(user, JOEL_LABEL);
    await user.type(screen.getByLabelText('Loan amount (PHP)'), '150000.00');
    await user.type(screen.getByLabelText('Tenor (months)'), '24');
    await user.type(screen.getByLabelText('Declared monthly income (PHP)'), '85000.00');
    await user.type(screen.getByLabelText('Verified monthly income (PHP)'), '85000.00');
    for (const name of ['Credit bureau check', 'Data processing (Data Privacy Act)', 'Terms and conditions']) {
      await user.click(screen.getByLabelText(name));
    }

    await user.click(screen.getByRole('button', { name: 'Submit application' }));

    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const formData = action.mock.calls[0]?.[1] as FormData;
    expect(formData.get('applicantId')).toBe(JOEL);
  });
});
