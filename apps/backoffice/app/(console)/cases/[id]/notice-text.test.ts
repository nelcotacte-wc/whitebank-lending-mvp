import type { ApplicationDetail, ApproverDecisionView, RecommendationView } from '@whitebank-lending-mvp/core/api';
import { REVIEW_REASON_CODES } from '@whitebank-lending-mvp/core/api';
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
import { listNoticeFor } from '../list-notice';
import { noticeFor, noticeToneFor, personDecisionLine } from './notice-text';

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

const ON_AUTOMATED_TERMS: RecommendationView = {
  ...COUNTER_OFFER,
  decision: 'approve',
  amount: '160000.00',
  tenorMonths: 24,
  matchesAutomated: true,
  reasonCode: null,
  reasonText: null,
  note: null,
};

const DECLINE_RECOMMENDATION: RecommendationView = {
  ...COUNTER_OFFER,
  decision: 'decline',
  amount: null,
  tenorMonths: null,
  matchesAutomated: false,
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

const DECLINE: ApproverDecisionView = {
  ...APPROVAL,
  id: '7e000000-0000-4000-8000-000000004002',
  decision: 'decline',
  amount: null,
  tenorMonths: null,
  grade: null,
  authority: null,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
  approver: { displayName: 'Ben Castro', roleLabel: 'Approver' },
};

const RETURN: ApproverDecisionView = {
  ...DECLINE,
  id: '7e000000-0000-4000-8000-000000004003',
  decision: 'return',
  reasonCode: null,
  reasonText: null,
};

function joel(overrides: Partial<ApplicationDetail>): ApplicationDetail {
  return joelReferredCase(overrides);
}

describe('noticeFor (console-ux: every consequential action ends with a status notice)', () => {
  it('Recommendation sent', () => {
    expect(noticeFor('recommend', joel({ status: 'RECOMMENDED' }))).toBe('Recommendation sent. An approver decides next.');
  });

  it('Approval within authority, with the amount and tenor of the approval', () => {
    const detail = joel({ status: 'APPROVED', approverDecisions: [APPROVAL] });
    expect(noticeFor('approve', detail)).toBe('Approved ₱120,000.00 over 36 months. The loan officer prepares the offer next.');
  });

  it('Approver declines', () => {
    expect(noticeFor('decline', joel({ status: 'DECLINED', approverDecisions: [DECLINE] }))).toBe(
      'Case declined. No further action is needed.',
    );
  });

  it('Offer prepared', () => {
    expect(noticeFor('prepare-offer', mariaApprovedCase({ offer: MARIA_OFFER }))).toBe(
      "Offer prepared. Record the borrower's acceptance next.",
    );
  });

  it('Acceptance recorded', () => {
    expect(noticeFor('accept-offer', mariaOfferAcceptedCase())).toBe('Acceptance recorded. Loan operations books the loan next.');
  });

  it('Booking submitted', () => {
    expect(noticeFor('submit-booking', mariaPendingCheckCase())).toBe(
      'Booking submitted. A loan operations supervisor checks it next.',
    );
  });

  it('Check books and pays out', () => {
    expect(noticeFor('check-booking', mariaDisbursedCase())).toBe(`Booked as ${MARIA_ACCOUNT_NUMBER} and paid out.`);
  });

  it('Check books but the payout fails', () => {
    const detail = mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)]);
    expect(noticeFor('check-booking', detail)).toBe(
      `Booked as ${MARIA_ACCOUNT_NUMBER}. The payout did not go through. See Disbursement.`,
    );
  });

  it('names the account number even when the core could not be read for the account', () => {
    const detail = mariaBookedCase([], { loanAccount: { status: 'unavailable', cause: 'outage', accountNumber: MARIA_ACCOUNT_NUMBER } });
    expect(noticeFor('retry-booking', detail)).toBe(
      `Booked as ${MARIA_ACCOUNT_NUMBER}. The payout did not go through. See Disbursement.`,
    );
  });

  it('Check or retry leaves the booking failed', () => {
    const detail = mariaBookingFailedCase([]);
    expect(noticeFor('check-booking', detail)).toBe('The booking did not go through. See Booking failed.');
    expect(noticeFor('retry-booking', detail)).toBe('The booking did not go through. See Booking failed.');
  });

  it('Payout retry succeeds', () => {
    expect(noticeFor('retry-disbursement', mariaDisbursedCase())).toBe('Payout sent. The case is disbursed.');
  });

  it('has no sentence when the case is not in the state the action leads to', () => {
    expect(noticeFor('recommend', joel({ status: 'REFERRED' }))).toBeNull();
    expect(noticeFor('approve', joel({ status: 'RECOMMENDED' }))).toBeNull();
    expect(noticeFor('decline', joel({ status: 'RECOMMENDED' }))).toBeNull();
    expect(noticeFor('prepare-offer', mariaApprovedCase())).toBeNull();
    expect(noticeFor('accept-offer', mariaApprovedCase())).toBeNull();
    expect(noticeFor('submit-booking', mariaOfferAcceptedCase())).toBeNull();
    expect(noticeFor('check-booking', mariaPendingCheckCase())).toBeNull();
    // A payout retry that leaves the case BOOKED is a refusal in the console, so it has no notice.
    expect(noticeFor('retry-disbursement', mariaBookedCase())).toBeNull();
  });
});

describe('noticeToneFor (a notice that reports a failure is not worded as a success)', () => {
  it('a booking that did not go through is destructive, for a check and for a retry', () => {
    const detail = mariaBookingFailedCase([]);
    expect(noticeToneFor('check-booking', detail)).toBe('destructive');
    expect(noticeToneFor('retry-booking', detail)).toBe('destructive');
  });

  it('a booking whose payout did not go through is a warning', () => {
    const detail = mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)]);
    expect(noticeToneFor('check-booking', detail)).toBe('warning');
    expect(noticeToneFor('retry-booking', detail)).toBe('warning');
  });

  it('a booking that paid out and the other actions stay success', () => {
    expect(noticeToneFor('check-booking', mariaDisbursedCase())).toBe('success');
    expect(noticeToneFor('retry-disbursement', mariaDisbursedCase())).toBe('success');
    expect(noticeToneFor('submit-booking', mariaPendingCheckCase())).toBe('success');
    expect(noticeToneFor('decline', joel({ status: 'DECLINED', approverDecisions: [DECLINE] }))).toBe('success');
  });
});

describe('listNoticeFor (the case list after a return)', () => {
  it('words only the allow-listed value', () => {
    expect(listNoticeFor('returned')).toBe('Case returned to the loan officer.');
  });

  it.each([undefined, '', 'RETURNED', 'returned ', '<b>hi</b>', 'toString', '__proto__', ['returned']])(
    'shows nothing for %j',
    (value) => {
      expect(listNoticeFor(value)).toBeNull();
    },
  );
});

describe('personDecisionLine (credit-approval: the case header shows the decision a person made)', () => {
  it('Recommended case', () => {
    const detail = joel({ status: 'RECOMMENDED', recommendations: [COUNTER_OFFER] });
    expect(personDecisionLine(detail)).toBe(
      'Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next.',
    );
  });

  it('a recommendation on the automated terms is not called a counter-offer', () => {
    const detail = joel({ status: 'RECOMMENDED', recommendations: [ON_AUTOMATED_TERMS] });
    expect(personDecisionLine(detail)).toBe('Recommended by Paolo Tan: ₱160,000.00 over 24 months. An approver decides next.');
  });

  it('a recommended decline says so', () => {
    const detail = joel({ status: 'RECOMMENDED', recommendations: [DECLINE_RECOMMENDATION] });
    expect(personDecisionLine(detail)).toBe('Recommended by Paolo Tan: a decline. An approver decides next.');
  });

  it('Approved counter-offer, carried to disbursement', () => {
    for (const status of ['APPROVED', 'OFFER_ACCEPTED', 'BOOKED', 'DISBURSED'] as const) {
      const detail = joel({ status, recommendations: [COUNTER_OFFER], approverDecisions: [APPROVAL] });
      expect(personDecisionLine(detail)).toBe('Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer.');
    }
  });

  it('Approved on the recommended terms', () => {
    const detail = joel({
      status: 'APPROVED',
      recommendations: [{ ...ON_AUTOMATED_TERMS, id: COUNTER_OFFER.id }],
      approverDecisions: [{ ...APPROVAL, amount: '160000.00', tenorMonths: 24 }],
    });
    expect(personDecisionLine(detail)).toBe('Approved by Rina Aquino: ₱160,000.00 over 24 months.');
  });

  it('Approver declined', () => {
    const detail = joel({ status: 'DECLINED', recommendations: [COUNTER_OFFER], approverDecisions: [DECLINE] });
    expect(personDecisionLine(detail)).toBe('Declined by Ben Castro: Affordability.');
  });

  it('words every review reason code by its label', () => {
    for (const code of REVIEW_REASON_CODES) {
      const line = personDecisionLine(
        joel({ status: 'DECLINED', recommendations: [COUNTER_OFFER], approverDecisions: [{ ...DECLINE, reasonCode: code }] }),
      );
      expect(line).toMatch(/^Declined by Ben Castro: [^:]+\.$/);
    }
  });

  it("Automated outcomes show no person's decision", () => {
    expect(personDecisionLine(mariaApprovedCase())).toBeNull();
    expect(personDecisionLine(joelReferredCase())).toBeNull();
  });

  it('shows nothing for a case returned to the loan officer, which waits for a new recommendation', () => {
    const detail = joel({ status: 'REFERRED', recommendations: [COUNTER_OFFER], approverDecisions: [RETURN] });
    expect(personDecisionLine(detail)).toBeNull();
  });

  it('shows the new recommendation after a return', () => {
    const detail = joel({ status: 'RECOMMENDED', recommendations: [COUNTER_OFFER], approverDecisions: [RETURN] });
    expect(personDecisionLine(detail)).toMatch(/^Recommended by Paolo Tan:/);
  });
});
