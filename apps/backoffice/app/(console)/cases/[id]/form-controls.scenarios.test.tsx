import type { ApplicationDetail, RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Input, Select, Textarea } from '@whitebank-lending-mvp/ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase, NO_CASE_ACTIONS } from '@/test-support/application-fixtures';

// console-ux "Form controls look and behave the same on every form", from the case panels' side: the recommendation
// form and the approver's decline and return form against the same primitives the application form uses. Gaps beyond
// review-panels.test.tsx (the approver's form, text fields and notes, the valid state, the fieldsets).

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { ApproverPanel } from './approver-panel';
import { RecommendationPanel } from './recommendation-panel';

const KEY = '13131313-1313-4313-8313-131313131313';
const COVERS: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };
const COUNTER_OFFER: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000005001',
  sequence: 1,
  decision: 'counter_offer',
  amount: '120000.00',
  tenorMonths: 36,
  matchesAutomated: false,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  note: 'Fits his take-home pay.',
  recommender: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
  createdAt: '2026-03-02T03:00:00.000Z',
};

function approverCase(): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: COVERS,
    actions: { ...NO_CASE_ACTIONS, decide: true },
  });
}

function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function enter(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

afterEach(cleanup);

describe('The approver decline form uses the shared controls', () => {
  it('shows an invalid reason select with the shared class, the invalid state and its message directly below', () => {
    render(<ApproverPanel application={approverCase()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Decline' }));

    const reason = screen.getByLabelText('Reason (required to decline)');
    const shared = render(<Select aria-invalid="true" aria-label="shared" />).getByLabelText('shared');
    expect(reason).toHaveAttribute('aria-invalid', 'true');
    expect(reason.className).toBe(shared.className);
    expect(reason.nextElementSibling).toHaveTextContent('Choose a reason.');
    expect(reason).toHaveAccessibleDescription(reason.nextElementSibling?.textContent ?? '');
  });

  it('fills the card with its fieldset and its form', () => {
    render(<ApproverPanel application={approverCase()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(screen.getByRole('group', { name: 'To decline or return' })).toHaveClass('w-full', 'min-w-0');
    expect(screen.getByRole('form', { name: 'Decision' })).toHaveClass('w-full');
  });

  it('gives the note field the shared look of a text area, and marks it invalid with a message tied to it', () => {
    render(<ApproverPanel application={approverCase()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Return to loan officer' }));

    const note = screen.getByLabelText('Note (required to decline or return)');
    const shared = render(<Textarea aria-invalid="true" aria-label="shared" />).getByLabelText('shared');
    expect(note.className).toBe(shared.className);
    expect(note).toHaveAttribute('aria-invalid', 'true');
    expect(note).toHaveAccessibleDescription('Enter a note of 1 to 1000 characters.');
  });

  it('leaves both fields unmarked, with no message, until something is refused', () => {
    render(<ApproverPanel application={approverCase()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    for (const label of ['Reason (required to decline)', 'Note (required to decline or return)']) {
      const field = screen.getByLabelText(label);
      expect(field).not.toHaveAttribute('aria-invalid');
      expect(field).not.toHaveAttribute('aria-describedby');
    }
  });

  it('clears the invalid mark from a field once the form is sent again with it filled', () => {
    render(<ApproverPanel application={approverCase()} idempotencyKey={KEY} monthlyRatePercent={null} />);
    click(screen.getByRole('button', { name: 'Decline' }));
    expect(screen.getByLabelText('Reason (required to decline)')).toHaveAttribute('aria-invalid', 'true');

    enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required to decline or return)'), 'Outside lending policy.');
    click(screen.getByRole('button', { name: 'Decline' }));

    expect(screen.getByLabelText('Reason (required to decline)')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Note (required to decline or return)')).not.toHaveAttribute('aria-invalid');
  });
});

describe('The recommendation form uses the shared controls', () => {
  function renderRecommendation(): void {
    render(
      <RecommendationPanel application={joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } })} idempotencyKey={KEY} />,
    );
  }

  it('gives the counter-offer amount and tenor the same class as a shared text field', () => {
    renderRecommendation();
    click(screen.getByRole('radio', { name: 'Counter-offer' }));

    const shared = render(<Input aria-label="shared" />).getByLabelText('shared');
    expect(screen.getByLabelText('Counter-offer amount (PHP)').className).toBe(shared.className);
    expect(screen.getByLabelText('Counter-offer tenor (months)').className).toBe(shared.className);
  });

  it('gives its note the same class as a shared text area, and the reason select the same class as a shared select', () => {
    renderRecommendation();
    click(screen.getByRole('radio', { name: 'Decline' }));

    expect(screen.getByLabelText('Note (required)').className).toBe(render(<Textarea aria-label="shared-note" />).getByLabelText('shared-note').className);
    expect(screen.getByLabelText('Reason (required)').className).toBe(render(<Select aria-label="shared-select" />).getByLabelText('shared-select').className);
  });

  it('marks an invalid amount like any other invalid field, with its message tied to it', () => {
    renderRecommendation();
    click(screen.getByRole('radio', { name: 'Counter-offer' }));
    enter(screen.getByLabelText('Counter-offer amount (PHP)'), '12e3');

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    const amount = screen.getByLabelText('Counter-offer amount (PHP)');
    expect(amount).toHaveAttribute('aria-invalid', 'true');
    expect(amount.getAttribute('aria-describedby')).toBeTruthy();
    expect(amount).toHaveValue('12e3');
  });

  it('fills the card with its radio group and its form', () => {
    renderRecommendation();

    expect(screen.getByRole('group', { name: 'Your recommendation' })).toHaveClass('w-full', 'min-w-0');
    expect(screen.getByRole('form', { name: 'Recommendation' })).toHaveClass('w-full');
  });
});
