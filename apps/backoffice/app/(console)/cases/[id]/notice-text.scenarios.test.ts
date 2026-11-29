import type { ApplicationDetail, ApproverDecisionView } from '@whitebank-lending-mvp/core/api';
import { describe, expect, it } from 'vitest';
import {
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  MARIA_OFFER,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaDisbursedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  payoutUnavailable,
} from '@/test-support/application-fixtures';
import { noticeFor } from './notice-text';

// console-ux "Every consequential action ends with a status notice": the sentence is worded from the case's
// resulting state, with money exact to the centavo. notice-text.test.ts has the table; these look at the edges.

const APPROVAL: ApproverDecisionView = {
  id: '7e000000-0000-4000-8000-000000004001',
  recommendationId: '7e000000-0000-4000-8000-000000003001',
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

function approved(overrides: Partial<ApproverDecisionView>): ApplicationDetail {
  return joelReferredCase({ status: 'APPROVED', approverDecisions: [{ ...APPROVAL, ...overrides }] });
}

describe('Approval within authority: the amount in the notice', () => {
  it.each([
    ['120000.00', '₱120,000.00'],
    ['120000.05', '₱120,000.05'],
    ['0.10', '₱0.10'],
    ['999999999.99', '₱999,999,999.99'],
    ['9007199254740993.01', '₱9,007,199,254,740,993.01'],
  ])('reads %s as %s without rounding', (amount, shown) => {
    expect(noticeFor('approve', approved({ amount }))).toBe(`Approved ${shown} over 36 months. The loan officer prepares the offer next.`);
  });

  it.each([6, 12, 36])('reads a tenor of %i months', (tenorMonths) => {
    expect(noticeFor('approve', approved({ tenorMonths }))).toContain(`over ${tenorMonths} months.`);
  });

  it('has no notice when the approval carries no amount or no tenor', () => {
    expect(noticeFor('approve', approved({ amount: null }))).toBeNull();
    expect(noticeFor('approve', approved({ tenorMonths: null }))).toBeNull();
  });

  it('has no notice when the case is APPROVED but holds only a decline, never an approval', () => {
    const detail = joelReferredCase({ status: 'APPROVED', approverDecisions: [{ ...APPROVAL, decision: 'decline', amount: null, tenorMonths: null }] });

    expect(noticeFor('approve', detail)).toBeNull();
  });

  it('has no notice when the case holds an approval but is no longer APPROVED (the offer was accepted since)', () => {
    expect(noticeFor('approve', joelReferredCase({ status: 'OFFER_ACCEPTED', approverDecisions: [APPROVAL] }))).toBeNull();
  });
});

describe('Booking results: a notice is never worded for the wrong state', () => {
  it('has no notice for a check or a booking retry while the case is still pending or accepted', () => {
    for (const kind of ['check-booking', 'retry-booking'] as const) {
      expect(noticeFor(kind, mariaPendingCheckCase())).toBeNull();
      expect(noticeFor(kind, mariaOfferAcceptedCase())).toBeNull();
    }
  });

  it('has no notice for a check, a retry or a payout retry on a case that has no booking at all', () => {
    for (const kind of ['check-booking', 'retry-booking', 'retry-disbursement'] as const) {
      expect(noticeFor(kind, mariaApprovedCase())).toBeNull();
    }
  });

  it('has no notice for a submitted booking when the case is already past the check', () => {
    expect(noticeFor('submit-booking', mariaBookedCase())).toBeNull();
    expect(noticeFor('submit-booking', mariaDisbursedCase())).toBeNull();
    expect(noticeFor('submit-booking', mariaBookingFailedCase([]))).toBeNull();
  });

  it('keeps a failed payout retry that left the case BOOKED without a notice, however many attempts it has', () => {
    const detail = mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER), payoutUnavailable(3, 'timeout', MARIA_ACCOUNT_NUMBER)]);

    expect(noticeFor('retry-disbursement', detail)).toBeNull();
  });

  it('names the account number of the case, whichever account the core reports', () => {
    const detail = mariaDisbursedCase({
      loanAccount: { status: 'unavailable', cause: 'timeout', accountNumber: 'SIM-LA-000001' },
    });

    expect(noticeFor('check-booking', detail)).toBe('Booked as SIM-LA-000001 and paid out.');
  });

  it('shows the failed-booking notice for a BOOKING_FAILED case even when the loan account is unreadable', () => {
    const detail = mariaBookingFailedCase([], { loanAccount: null });

    expect(noticeFor('check-booking', detail)).toBe('The booking did not go through. See Booking failed.');
  });

  it('has no booking notice when a DISBURSED case has no loan account to name', () => {
    expect(noticeFor('check-booking', mariaDisbursedCase({ loanAccount: null }))).toBeNull();
  });
});

describe('Offer prepared and acceptance', () => {
  it('has no notice for a prepared offer while the case still has none', () => {
    expect(noticeFor('prepare-offer', mariaApprovedCase({ offer: null }))).toBeNull();
  });

  it('words a prepared offer from the stored offer, whatever the case status', () => {
    expect(noticeFor('prepare-offer', joelReferredCase({ status: 'APPROVED', offer: MARIA_OFFER }))).toBe(
      "Offer prepared. Record the borrower's acceptance next.",
    );
  });

  it('has no notice for an acceptance while the case is only APPROVED, with the offer stored', () => {
    expect(noticeFor('accept-offer', mariaApprovedCase({ offer: MARIA_OFFER }))).toBeNull();
  });
});

describe('Notices are one sentence each, never a markup or an alert word', () => {
  it('every notice the table can produce is plain text of one sentence or two, with no angle bracket', () => {
    const texts = [
      noticeFor('recommend', joelReferredCase({ status: 'RECOMMENDED' })),
      noticeFor('approve', approved({})),
      noticeFor('decline', joelReferredCase({ status: 'DECLINED' })),
      noticeFor('prepare-offer', mariaApprovedCase({ offer: MARIA_OFFER })),
      noticeFor('accept-offer', mariaOfferAcceptedCase()),
      noticeFor('submit-booking', mariaPendingCheckCase()),
      noticeFor('check-booking', mariaDisbursedCase()),
      noticeFor('check-booking', mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)])),
      noticeFor('check-booking', mariaBookingFailedCase([])),
      noticeFor('retry-booking', mariaDisbursedCase()),
      noticeFor('retry-disbursement', mariaDisbursedCase()),
    ];

    expect(texts.every((text) => text !== null)).toBe(true);
    for (const text of texts) {
      expect(text).not.toMatch(/[<>]/);
      expect(text).toMatch(/\.$/);
    }
  });
});
