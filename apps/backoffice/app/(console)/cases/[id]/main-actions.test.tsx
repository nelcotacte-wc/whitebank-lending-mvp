import type { ApplicationDetail, RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookingAttempt,
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  CAN_SUBMIT_BOOKING,
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  MARIA_OFFER,
  NO_CASE_ACTIONS,
  payoutUnavailable,
} from '@/test-support/application-fixtures';

// Scenario "The main action reads on gold" (console-ux): the one main action of each case panel is an accent
// button, so it draws ink on gold. Labels are the ones the e2e journeys already use.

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
import { BookingCheckPanel } from './booking-check-panel';
import { BookingFailurePanel } from './booking-failure-panel';
import { BookingPanel } from './booking-panel';
import { DisbursementPanel } from './disbursement-panel';
import { OfferPanel } from './offer-panel';
import { RecommendationPanel } from './recommendation-panel';

const KEY = '33333333-3333-4333-8333-333333333333';
const ACCENT = ['bg-accent', 'text-accent-foreground'];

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
const WITHIN: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };

const CAN = { ...NO_CASE_ACTIONS };

afterEach(cleanup);

function button(name: string): HTMLElement {
  return screen.getByRole('button', { name });
}

describe('Main actions render as accent buttons', () => {
  it('Send recommendation', () => {
    const application: ApplicationDetail = joelReferredCase({ actions: { ...CAN, recommend: true } });
    render(<RecommendationPanel application={application} idempotencyKey={KEY} />);

    expect(button('Send recommendation')).toHaveClass(...ACCENT);
  });

  it('Approve, while Decline and Return to loan officer stay plain default buttons', () => {
    const application = joelReferredCase({
      status: 'RECOMMENDED',
      recommendations: [COUNTER_OFFER],
      viewerAuthority: WITHIN,
      actions: { ...CAN, decide: true },
    });
    render(<ApproverPanel application={application} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(button('Approve')).toHaveClass(...ACCENT);
    expect(button('Decline')).not.toHaveClass('bg-accent');
    expect(button('Return to loan officer')).not.toHaveClass('bg-accent');
  });

  it('Prepare offer', () => {
    render(<OfferPanel application={mariaApprovedCase({ actions: { ...CAN, prepareOffer: true } })} idempotencyKey={KEY} />);

    expect(button('Prepare offer')).toHaveClass(...ACCENT);
  });

  it('Record acceptance and e-signature', () => {
    const application = mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...CAN, acceptOffer: true } });
    render(<OfferPanel application={application} idempotencyKey={KEY} />);

    expect(button('Record acceptance and e-signature')).toHaveClass(...ACCENT);
  });

  it('Submit booking for check', () => {
    const application = mariaOfferAcceptedCase({ actions: CAN_SUBMIT_BOOKING });
    render(<BookingPanel application={application} idempotencyKey={KEY} />);

    expect(button('Submit booking for check')).toHaveClass(...ACCENT);
  });

  it('Check, book and disburse', () => {
    const application = mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING });
    render(<BookingCheckPanel application={application} idempotencyKey={KEY} />);

    expect(button('Check, book and disburse')).toHaveClass(...ACCENT);
  });

  it('Retry booking', () => {
    const application = mariaBookingFailedCase([bookingAttempt({ sequence: 1 })], { actions: CAN_RETRY_BOOKING });
    render(<BookingFailurePanel application={application} idempotencyKey={KEY} />);

    expect(button('Retry booking')).toHaveClass(...ACCENT);
  });

  it('Retry disbursement', () => {
    const application = mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)], { actions: CAN_RETRY_DISBURSEMENT });
    render(<DisbursementPanel application={application} idempotencyKey={KEY} />);

    expect(button('Retry disbursement')).toHaveClass(...ACCENT);
  });
});
