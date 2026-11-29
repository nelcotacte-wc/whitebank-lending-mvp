import type {
  ApplicationDetail,
  ApproverDecisionView,
  RecommendationView,
  ViewerAuthorityView,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase } from '@/test-support/application-fixtures';

// console-ux "Refusing actions look destructive" (Approver's refusing actions), and credit-approval "The case
// header shows the decision a person made" as the page renders it.

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { ApproverPanel } from './approver-panel';
import { CaseDetailView } from './case-detail-view';

const KEY = '33333333-3333-4333-8333-333333333333';
const DESTRUCTIVE = ['bg-destructive', 'text-destructive-foreground'];

const NO_ACTIONS = { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] } as const;
const WITHIN: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };

const COUNTER_OFFER: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000003001',
  sequence: 1,
  decision: 'counter_offer',
  amount: '120000.00',
  tenorMonths: 36,
  matchesAutomated: false,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  note: 'Lower instalment fits his take-home pay.',
  recommender: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
  createdAt: '2026-03-02T03:00:00.000Z',
};

const APPROVAL: ApproverDecisionView = {
  id: '7e000000-0000-4000-8000-000000004001',
  recommendationId: COUNTER_OFFER.id,
  decision: 'approve',
  amount: '120000.00',
  tenorMonths: 36,
  grade: 'C',
  authority: { maxAmount: '250000.00', grades: ['A', 'B', 'C'] },
  reasonCode: null,
  reasonText: null,
  note: null,
  approver: { displayName: 'Rina Aquino', roleLabel: 'Approver' },
  createdAt: '2026-03-03T03:00:00.000Z',
};

function recommended(): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: WITHIN,
    actions: { ...NO_ACTIONS, decide: true },
  });
}

afterEach(cleanup);

describe('Approver panel refusing actions', () => {
  it('Decline and Return to loan officer are destructive, and Approve is not', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(screen.getByRole('button', { name: 'Decline' })).toHaveClass(...DESTRUCTIVE);
    expect(screen.getByRole('button', { name: 'Return to loan officer' })).toHaveClass(...DESTRUCTIVE);
    expect(screen.getByRole('button', { name: 'Approve' })).not.toHaveClass('bg-destructive');
  });

  it('the decline confirmation has Cancel first and a destructive confirm button', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);
    fireEvent.change(screen.getByLabelText('Reason (required to decline)'), { target: { value: 'RVW_POLICY' } });
    fireEvent.change(screen.getByLabelText('Note (required to decline or return)'), { target: { value: 'Outside policy.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Decline' }));

    const dialog = screen.getByRole('dialog');
    const [first, second] = within(dialog).getAllByRole('button');
    expect(first).toHaveTextContent('Cancel');
    expect(second).toHaveTextContent('Confirm decline');
    expect(second).toHaveClass(...DESTRUCTIVE);
  });

  it('the return confirmation has a destructive confirm button', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);
    fireEvent.change(screen.getByLabelText('Note (required to decline or return)'), { target: { value: 'Check the payslip.' } });

    fireEvent.click(screen.getByRole('button', { name: 'Return to loan officer' }));

    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm return' })).toHaveClass(...DESTRUCTIVE);
  });

  it('the approval confirmation is not destructive', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm approval' })).not.toHaveClass('bg-destructive');
  });
});

describe('Case header "Decision by a person"', () => {
  function headerFact(): HTMLElement | null {
    const term = screen.queryByText('Decision by a person', { selector: 'dt' });
    return term?.nextElementSibling instanceof HTMLElement ? term.nextElementSibling : null;
  }

  it('shows the recommendation on a RECOMMENDED case', () => {
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);

    expect(headerFact()).toHaveTextContent(
      'Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next.',
    );
  });

  it('shows the approval, with the outcome banner still the automated decision', () => {
    const application = joelReferredCase({
      status: 'APPROVED',
      recommendations: [COUNTER_OFFER],
      approverDecisions: [APPROVAL],
      viewerAuthority: null,
      actions: NO_ACTIONS,
    });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    expect(headerFact()).toHaveTextContent('Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer.');
    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByRole('heading', { name: 'Referred for review' })).toBeVisible();
    expect(within(banner).getByText('Automated decision')).toBeVisible();
  });

  it('shows no line for an automated outcome with no person', () => {
    render(<CaseDetailView application={joelReferredCase({ actions: NO_ACTIONS })} idempotencyKey={KEY} />);

    expect(headerFact()).toBeNull();
    expect(screen.getByText('Applicant', { selector: 'dt' })).toBeVisible();
  });
});
