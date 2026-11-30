import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Role } from '@whitebank-lending-mvp/core/api';
import {
  CAN_RETRY_DISBURSEMENT,
  joelDisbursedCase,
  mariaApprovedCase,
  mariaBookedCase,
  mariaOfferAcceptedCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
} from '@/test-support/application-fixtures';

// console-ux focus (design D8): an action's own panel must not change place when the action succeeds, or React
// remounts it and the keyboard focus falls to <body>. The same DOM node before and after is the proof.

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

const KEY = '77777777-7777-4777-8777-777777777777';

afterEach(cleanup);

describe('A panel keeps its place when its own action changes the case', () => {
  it('the offer panel stays the same element when the loan officer records the acceptance', () => {
    const before = mariaApprovedCase({
      offer: mariaOfferAcceptedCase().offer,
      actions: { ...NO_CASE_ACTIONS, acceptOffer: true },
    });
    const { rerender } = render(<CaseDetailView application={before} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);
    const panel = screen.getByRole('region', { name: 'Offer' });

    rerender(<CaseDetailView application={mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS })} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);

    expect(screen.getByRole('region', { name: 'Offer' })).toBe(panel);
  });

  it('the disbursement panel stays the same element when the payout retry succeeds', () => {
    const before = mariaBookedCase([payoutUnavailable(2, 'outage', '1')], { actions: CAN_RETRY_DISBURSEMENT });
    const { rerender } = render(<CaseDetailView application={before} idempotencyKey={KEY} viewerRole={Role.LoanOperations} />);
    const panel = screen.getByRole('region', { name: 'Disbursement' });

    rerender(<CaseDetailView application={joelDisbursedCase({ actions: NO_CASE_ACTIONS })} idempotencyKey={KEY} viewerRole={Role.LoanOperations} />);

    expect(screen.getByRole('region', { name: 'Disbursement' })).toBe(panel);
  });
});
