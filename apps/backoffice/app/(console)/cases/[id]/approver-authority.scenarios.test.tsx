import {
  type ApplicationDetail,
  NOT_APPROVABLE_TEXT,
  type RecommendationView,
  REVIEW_MESSAGES,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase, NO_CASE_ACTIONS } from '@/test-support/application-fixtures';

// credit-approval "An approver outside their authority is told what happens next".

vi.mock('./actions', () => ({ approverDecisionAction: vi.fn() }));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { ApproverPanel } from './approver-panel';

const KEY = '55555555-5555-4555-8555-555555555555';
const NEXT_STEP =
  'Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer.';

const RECOMMENDER = { displayName: 'Paolo Tan', roleLabel: 'Loan officer' };
const COUNTER_OFFER: RecommendationView = {
  id: '7e000000-0000-4000-8000-000000003001',
  sequence: 1,
  decision: 'counter_offer',
  amount: '480000.00',
  tenorMonths: 36,
  matchesAutomated: false,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  note: 'Fits his take-home pay.',
  recommender: RECOMMENDER,
  createdAt: '2026-03-02T03:00:00.000Z',
};
const DECLINE: RecommendationView = {
  ...COUNTER_OFFER,
  id: '7e000000-0000-4000-8000-000000003002',
  decision: 'decline',
  amount: null,
  tenorMonths: null,
  reasonCode: 'RVW_POLICY',
  reasonText: 'Policy: the application is outside lending policy.',
};

function recommended(viewerAuthority: ViewerAuthorityView, recommendation: RecommendationView, overrides: Partial<ApplicationDetail> = {}) {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [recommendation],
    viewerAuthority,
    actions: { ...NO_CASE_ACTIONS, decide: true },
    ...overrides,
  });
}

function renderPanel(application: ApplicationDetail): void {
  render(<ApproverPanel application={application} idempotencyKey={KEY} monthlyRatePercent={null} />);
}

function approveIsUnavailable(): void {
  expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Return to loan officer' })).toBeEnabled();
}

afterEach(cleanup);

describe('Approver panel next step when authority does not cover the case', () => {
  it('shows the amount reason unchanged, then the next-step sentence (Amount above authority)', () => {
    const reason = REVIEW_MESSAGES.amountAboveAuthority('480000.00', '250000.00');
    renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason }, COUNTER_OFFER));

    const refusal = screen.getByText(`Approve is unavailable. ${reason}`);
    expect(refusal).toHaveTextContent('₱480,000.00 is above your approval authority of ₱250,000.00.');
    const next = screen.getByText(NEXT_STEP);
    expect(next).not.toBe(refusal);
    expect(refusal.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(refusal).not.toHaveTextContent('Another approver');
    approveIsUnavailable();
  });

  it('shows the grade reason unchanged, then the same sentence (Grade outside authority)', () => {
    const reason = REVIEW_MESSAGES.gradeOutsideAuthority('E', ['A', 'B', 'C']);
    renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason }, { ...COUNTER_OFFER, amount: '120000.00' }));

    expect(screen.getByText(`Approve is unavailable. ${reason}`)).toBeVisible();
    expect(screen.getByText(NEXT_STEP)).toBeVisible();
    approveIsUnavailable();
  });

  it('shows the sentence when the approver has no authority recorded', () => {
    renderPanel(recommended({ maxAmount: null, grades: [], covers: false, reason: REVIEW_MESSAGES.noAuthority }, COUNTER_OFFER));

    expect(screen.getByText(NEXT_STEP)).toBeVisible();
  });

  it('shows no sentence for a recommended decline (Recommended decline shows no next-step sentence)', () => {
    const reason = NOT_APPROVABLE_TEXT.recommended_decline;
    renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason }, DECLINE));

    expect(screen.getByText(`Approve is unavailable. ${reason}`)).toBeVisible();
    expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
    approveIsUnavailable();
  });

  it('shows no sentence for a case with no grade (Case that can not be approved)', () => {
    const base = joelReferredCase();
    const reason = NOT_APPROVABLE_TEXT.no_grade;
    renderPanel(
      recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason }, { ...COUNTER_OFFER, amount: '120000.00' }, {
        decision: {
          ...base.decision,
          grade: null,
          reasons: [{ code: 'REF_BUREAU_UNAVAILABLE', text: 'The simulated credit bureau was unavailable.' }],
        },
      }),
    );

    expect(screen.getByText(`Approve is unavailable. ${reason}`)).toBeVisible();
    expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
    approveIsUnavailable();
  });

  it('shows no sentence for every not-approvable wording', () => {
    for (const reason of Object.values(NOT_APPROVABLE_TEXT)) {
      renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason }, COUNTER_OFFER));
      expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
      cleanup();
    }
  });

  it('shows no sentence when there is no recommendation to check (reason is null)', () => {
    renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason: null }, COUNTER_OFFER));

    expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
  });

  it('shows no sentence when the authority covers the case, and Approve is available (Authority covers the case)', () => {
    renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null }, { ...COUNTER_OFFER, amount: '120000.00' }));

    expect(screen.queryByText(/Another approver/)).not.toBeInTheDocument();
    expect(screen.getByText('This case is within your authority')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('keeps the sentence as its own element, apart from the reason', () => {
    const reason = REVIEW_MESSAGES.amountAboveAuthority('480000.00', '250000.00');
    renderPanel(recommended({ maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: false, reason }, COUNTER_OFFER));

    expect(within(screen.getByRole('region', { name: 'Your decision' })).getAllByText(NEXT_STEP)).toHaveLength(1);
    expect(screen.getByText(NEXT_STEP).tagName).toBe('P');
  });
});
