import type { ApplicationFormOptions } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApplicationForm } from './components/application-form';
import { INITIAL_APPLICATION_FORM_STATE } from './components/application-form-schema';
import { Input } from './primitives/input';
import { Select } from './primitives/select';
import { Textarea } from './primitives/textarea';

// console-ux "Form controls look and behave the same on every form": every text control of the application form
// against the shared primitives, valid and invalid. Gaps beyond form-controls.scenarios.test.tsx.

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

const TEXT_FIELDS = ['Loan amount (PHP)', 'Tenor (months)', 'Declared monthly income (PHP)', 'Verified monthly income (PHP)'] as const;

function renderForm() {
  return render(
    <ApplicationForm
      options={OPTIONS}
      idempotencyKey="14141414-1414-4414-8414-141414141414"
      action={vi.fn()}
      initialState={INITIAL_APPLICATION_FORM_STATE}
    />,
  );
}

describe('Every text control of the application form shares one look', () => {
  it('gives each text field the class of the shared input and the applicant select the class of the shared select', () => {
    renderForm();

    const input = render(<Input aria-label="shared-input" />).getByLabelText('shared-input').className;
    const select = render(<Select aria-label="shared-select" />).getByLabelText('shared-select').className;
    for (const label of TEXT_FIELDS) {
      expect(screen.getByLabelText(label).className, label).toBe(input);
    }
    expect(screen.getByLabelText('Applicant').className).toContain(select);
    expect(input).toBe(render(<Textarea aria-label="shared-text" />).getByLabelText('shared-text').className);
  });

  it('draws the invalid border from the aria-invalid attribute, for every field and the select alike', () => {
    renderForm();

    const input = render(<Input aria-label="shared-input" />).getByLabelText('shared-input').className;
    expect(input).toContain('aria-[invalid=true]:border-destructive');
    expect(screen.getByLabelText('Applicant').className).toContain('aria-[invalid=true]:border-destructive');
  });

  it('marks every empty required field invalid and none of the valid ones, with a message tied to each', async () => {
    renderForm();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Submit application' }));

    for (const label of ['Applicant', ...TEXT_FIELDS]) {
      const field = await screen.findByLabelText(label);
      expect(field, label).toHaveAttribute('aria-invalid', 'true');
      const messageId = (field.getAttribute('aria-describedby') ?? '').split(' ').find((id) => id.endsWith('-error'));
      expect(messageId, `${label} message id`).toBeTruthy();
      expect(document.getElementById(messageId as string), label).toHaveTextContent(/\S/);
    }
  });

  it('leaves a field with no invalid mark before anything is sent', () => {
    renderForm();

    for (const label of ['Applicant', ...TEXT_FIELDS]) {
      expect(screen.getByLabelText(label), label).not.toHaveAttribute('aria-invalid');
    }
  });

  it('fills the card with the consents fieldset, and gives the whole form the card width', () => {
    renderForm();

    expect(screen.getByRole('group', { name: 'Consents' })).toHaveClass('w-full', 'min-w-0');
    expect(screen.getByRole('form', { name: 'New application' })).toHaveClass('w-full');
  });

  it('gives every consent checkbox the same size and focus ring', () => {
    renderForm();

    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    const classes = new Set(boxes.map((box) => box.className));
    expect(classes.size).toBe(1);
    expect([...classes][0]).toContain('focus-visible:ring-2');
  });
});
