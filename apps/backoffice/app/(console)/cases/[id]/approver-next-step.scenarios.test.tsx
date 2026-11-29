import { type ApplicationDetail, NOT_APPROVABLE_TEXT, type RecommendationView, REVIEW_MESSAGES, type ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase, NO_CASE_ACTIONS } from '@/test-support/application-fixtures';

// credit-approval "An approver outside their authority is told what happens next": the console never works out
// authority again, so the sentence follows the API's covers and reason alone. Gaps beyond
// approver-authority.scenarios.test.tsx.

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

import { CaseDetailView } from './case-detail-view';

const KEY = '88888888-8888-4888-8888-888888888888';
const NEXT_STEP =
  'Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer.';

const COUNTER_OFFER: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000004001',
  sequence: 1,
  decision: 'counter_offer',
  amount: '480000.00',
  tenorMonths: 36,
  matchesAutomated: false,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  note: 'Fits his take-home pay.',
  recommender: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
  createdAt: '2026-03-02T03:00:00.000Z',
};

function page(viewerAuthority: ViewerAuthorityView, recommendation: RecommendationView = COUNTER_OFFER): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [recommendation],
    viewerAuthority,
    actions: { ...NO_CASE_ACTIONS, decide: true },
  });
}

afterEach(cleanup);

describe('Next-step sentence follows the API answer, not the console arithmetic', () => {
  it('shows the sentence once on the whole case page when the API says the authority does not cover', () => {
    const reason = REVIEW_MESSAGES.amountAboveAuthority('480000.00', '250000.00');
    render(<CaseDetailView application={page({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason })} idempotencyKey={KEY} />);

    expect(screen.getAllByText(NEXT_STEP)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('shows no sentence and keeps Approve when the API says covers even though the amount is above the stated maximum', () => {
    render(
      <CaseDetailView application={page({ maxAmount: '100000.00', grades: ['A'], covers: true, reason: null })} idempotencyKey={KEY} />,
    );

    expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('shows the API reason and the sentence when the API says it does not cover, though the amount is below the stated maximum', () => {
    const reason = 'The API declined this for a reason the console cannot see.';
    render(
      <CaseDetailView
        application={page({ maxAmount: '900000.00', grades: ['A', 'B', 'C', 'D', 'E'], covers: false, reason }, { ...COUNTER_OFFER, amount: '1000.00' })}
        idempotencyKey={KEY}
      />,
    );

    expect(screen.getByText(`Approve is unavailable. ${reason}`)).toBeVisible();
    expect(screen.getByText(NEXT_STEP)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('keeps the sentence out of the refusal message and out of any alert', () => {
    const reason = REVIEW_MESSAGES.amountAboveAuthority('480000.00', '250000.00');
    render(<CaseDetailView application={page({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason })} idempotencyKey={KEY} />);

    expect(screen.getByText(NEXT_STEP).closest('[role="alert"]')).toBeNull();
    expect(screen.getByText(`Approve is unavailable. ${reason}`)).not.toHaveTextContent('Another approver');
  });

  it('adds no alert for the sentence compared with a case the authority covers', () => {
    const reason = REVIEW_MESSAGES.amountAboveAuthority('480000.00', '250000.00');
    const { unmount } = render(
      <CaseDetailView application={page({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null })} idempotencyKey={KEY} />,
    );
    const covered = screen.queryAllByRole('alert').length;
    unmount();

    render(<CaseDetailView application={page({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason })} idempotencyKey={KEY} />);

    expect(screen.queryAllByRole('alert')).toHaveLength(covered);
  });

  it.each(Object.entries(NOT_APPROVABLE_TEXT))('names no other approver for %s, and still lets the approver decline or return', (_reasonKey, reason) => {
    render(<CaseDetailView application={page({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason })} idempotencyKey={KEY} />);

    expect(screen.queryByText(/Another approver|another approver/)).not.toBeInTheDocument();
    const decision = within(screen.getByRole('region', { name: 'Your decision' }));
    expect(decision.getByText(`Approve is unavailable. ${reason}`)).toBeVisible();
    expect(decision.getByRole('button', { name: 'Decline' })).toBeEnabled();
    expect(decision.getByRole('button', { name: 'Return to loan officer' })).toBeEnabled();
  });

  it('shows no sentence when the viewer has no authority record at all', () => {
    render(<CaseDetailView application={{ ...page({ maxAmount: null, grades: [], covers: true, reason: null }), viewerAuthority: null }} idempotencyKey={KEY} />);

    expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
  });
});
