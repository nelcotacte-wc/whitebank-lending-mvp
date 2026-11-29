import { ApplicationStatus, type CurrentDecisionView, type DecisionView, RecommendDecision, ReviewReasonCode, Role, toDecimal } from '@whitebank-lending-mvp/core';
import type { CaseEvent } from '../application-lifecycle/case-event.entity';
import type { OfferAcceptance } from '../offers/offer-acceptance.entity';
import type { Offer } from '../offers/offer.entity';
import type { ApprovalDecision } from '../referral-review/approval-decision.entity';
import type { Recommendation } from '../referral-review/recommendation.entity';
import {
  SYSTEM_ACTOR,
  offerDifference,
  toAcceptanceView,
  toApproverDecisionView,
  toCaseActions,
  toCaseEventView,
  toChangesView,
  toDetail,
  toOfferView,
  toPricingView,
  toRecommendationView,
  UNKNOWN_STAFF_NAME,
} from './application-read.mapper';
import type { Application } from './application.entity';

function event(overrides: Partial<CaseEvent>): CaseEvent {
  return {
    id: 'e-1',
    tenantId: 't-1',
    applicationId: 'a-1',
    sequence: 1,
    actorType: 'staff',
    actorUserId: 'u-1',
    actorRole: Role.LoanOfficer,
    fromStatus: null,
    toStatus: 'DRAFT',
    reason: 'Application captured.',
    changes: {},
    occurredAt: new Date('2026-11-28T01:02:03.000Z'),
    ...overrides,
  };
}

describe('toCaseEventView (design D7: history actor mapping)', () => {
  const names = new Map([['u-1', 'Paolo Tan']]);

  it('maps a system row to "System (automated decision)" with the role label "System"', () => {
    const view = toCaseEventView(
      event({ actorType: 'system', actorUserId: null, actorRole: null, fromStatus: 'SUBMITTED', toStatus: 'REFERRED' }),
      names,
    );

    expect(view.actor).toEqual({ kind: 'system', displayName: 'System (automated decision)', roleLabel: 'System' });
    expect(view.actor).toBe(SYSTEM_ACTOR);
  });

  it('maps a staff row to the display name and the role label', () => {
    const view = toCaseEventView(event({}), names);

    expect(view.actor).toEqual({ kind: 'staff', displayName: 'Paolo Tan', roleLabel: 'Loan officer' });
    expect(view).toMatchObject({ sequence: 1, occurredAt: '2026-11-28T01:02:03.000Z', fromStatus: null, toStatus: 'DRAFT' });
  });

  it('does not invent a name for a staff user it cannot find', () => {
    const view = toCaseEventView(event({ actorUserId: 'u-missing' }), names);

    expect(view.actor.displayName).toBe(UNKNOWN_STAFF_NAME);
  });
});

describe('toChangesView', () => {
  it('reads { before, after } objects', () => {
    expect(toChangesView({ before: { status: 'DRAFT' }, after: { status: 'SUBMITTED', version: 2 } })).toEqual({
      before: { status: 'DRAFT' },
      after: { status: 'SUBMITTED', version: 2 },
    });
  });

  it('reads a { field: { before, after } } shape as no changes, since the service never writes it', () => {
    expect(toChangesView({ amount: { before: null, after: '250000.00' } })).toEqual({ before: {}, after: {} });
  });

  it('reads an empty or malformed value as no changes', () => {
    expect(toChangesView({})).toEqual({ before: {}, after: {} });
    expect(toChangesView(null)).toEqual({ before: {}, after: {} });
    expect(toChangesView([1, 2])).toEqual({ before: {}, after: {} });
  });
});

describe('toRecommendationView', () => {
  const names = new Map([['u-1', 'Paolo Tan']]);
  const recommendation: Recommendation = {
    id: 'r-1',
    tenantId: 't-1',
    applicationId: 'a-1',
    sequence: 2,
    recommenderId: 'u-1',
    decision: RecommendDecision.CounterOffer,
    amount: toDecimal('120000'),
    tenorMonths: 36,
    matchesAutomated: false,
    reasonCode: ReviewReasonCode.Affordability,
    note: 'Lower instalment fits his take-home pay.',
    idempotencyKey: 'k-1',
    requestFingerprint: 'f',
    createdAt: new Date('2026-11-28T02:00:00.000Z'),
  };

  it('shows the amount as a decimal string, the staff wording of the reason and the recommender', () => {
    expect(toRecommendationView(recommendation, names)).toEqual({
      id: 'r-1',
      sequence: 2,
      decision: 'counter_offer',
      amount: '120000.00',
      tenorMonths: 36,
      matchesAutomated: false,
      reasonCode: 'RVW_AFFORDABILITY',
      reasonText: "Affordability: a lower instalment fits the applicant's income.",
      note: 'Lower instalment fits his take-home pay.',
      recommender: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      createdAt: '2026-11-28T02:00:00.000Z',
    });
  });

  it('shows a decline with no terms and an unknown recommender by the safeguard name', () => {
    const view = toRecommendationView(
      { ...recommendation, decision: RecommendDecision.Decline, amount: null, tenorMonths: null, recommenderId: 'u-9' },
      names,
    );
    expect(view).toMatchObject({ amount: null, tenorMonths: null });
    expect(view.recommender.displayName).toBe(UNKNOWN_STAFF_NAME);
  });
});

describe('toApproverDecisionView', () => {
  const names = new Map([['u-2', 'Rina Aquino']]);
  const approval: ApprovalDecision = {
    id: 'd-1',
    tenantId: 't-1',
    applicationId: 'a-1',
    recommendationId: 'r-1',
    approverId: 'u-2',
    decision: 'approve',
    amount: toDecimal('120000'),
    tenorMonths: 36,
    grade: 'C',
    authorityId: 'au-1',
    authorityMaxAmount: toDecimal('1000000'),
    authorityGrades: ['C', 'A', 'B'],
    reasonCode: null,
    note: null,
    idempotencyKey: 'k-2',
    requestFingerprint: 'f',
    createdAt: new Date('2026-11-28T03:00:00.000Z'),
  };

  it('shows an approval with its terms, grade and the authority as stored with it', () => {
    expect(toApproverDecisionView(approval, names)).toEqual({
      id: 'd-1',
      recommendationId: 'r-1',
      decision: 'approve',
      amount: '120000.00',
      tenorMonths: 36,
      grade: 'C',
      authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] },
      reasonCode: null,
      reasonText: null,
      note: null,
      approver: { displayName: 'Rina Aquino', roleLabel: 'Approver' },
      createdAt: '2026-11-28T03:00:00.000Z',
    });
  });

  it('shows a decline with its reason and note and no terms or authority', () => {
    const view = toApproverDecisionView(
      {
        ...approval,
        decision: 'decline',
        amount: null,
        tenorMonths: null,
        grade: null,
        authorityId: null,
        authorityMaxAmount: null,
        authorityGrades: null,
        reasonCode: ReviewReasonCode.Affordability,
        note: 'Repayment is too heavy.',
      },
      names,
    );

    expect(view).toMatchObject({
      decision: 'decline',
      amount: null,
      grade: null,
      authority: null,
      reasonText: "Affordability: a lower instalment fits the applicant's income.",
      note: 'Repayment is too heavy.',
    });
  });

  it('does not invent a name for an approver it cannot find', () => {
    expect(toApproverDecisionView({ ...approval, approverId: 'u-9' }, names).approver.displayName).toBe(UNKNOWN_STAFF_NAME);
  });
});

const NO_OFFER = { offerPrepared: false, hasTermsToOffer: true } as const;
const WITH_OFFER = { offerPrepared: true, hasTermsToOffer: true } as const;

describe('toCaseActions', () => {
  it('offers the decision to an approver on a RECOMMENDED case only', () => {
    expect(toCaseActions({ role: Role.Approver, status: ApplicationStatus.Recommended, offer: NO_OFFER }).decide).toBe(true);
    expect(toCaseActions({ role: Role.Approver, status: ApplicationStatus.Approved, offer: NO_OFFER }).decide).toBe(false);
    expect(toCaseActions({ role: Role.Approver, status: ApplicationStatus.Referred, offer: NO_OFFER }).decide).toBe(false);
  });

  it('offers the decision to no other role', () => {
    expect(toCaseActions({ role: Role.LoanOfficer, status: ApplicationStatus.Recommended, offer: NO_OFFER }).decide).toBe(false);
    expect(toCaseActions({ role: Role.LoanOperations, status: ApplicationStatus.Recommended, offer: NO_OFFER }).decide).toBe(false);
    expect(toCaseActions({ role: Role.TenantAdmin, status: ApplicationStatus.Recommended, offer: NO_OFFER }).decide).toBe(false);
  });

  it('offers the recommendation to a loan officer on a REFERRED case only', () => {
    expect(toCaseActions({ role: Role.LoanOfficer, status: ApplicationStatus.Referred, offer: NO_OFFER }).recommend).toBe(true);
    expect(toCaseActions({ role: Role.LoanOfficer, status: ApplicationStatus.AutoApproved, offer: NO_OFFER }).recommend).toBe(false);
    expect(toCaseActions({ role: Role.LoanOfficer, status: ApplicationStatus.Recommended, offer: NO_OFFER }).recommend).toBe(false);
  });

  it('offers it to no other role', () => {
    expect(toCaseActions({ role: Role.Approver, status: ApplicationStatus.Referred, offer: NO_OFFER }).recommend).toBe(false);
    expect(toCaseActions({ role: Role.LoanOperations, status: ApplicationStatus.Referred, offer: NO_OFFER }).recommend).toBe(false);
    expect(toCaseActions({ role: Role.TenantAdmin, status: ApplicationStatus.Referred, offer: NO_OFFER }).recommend).toBe(false);
  });

  it.each([ApplicationStatus.AutoApproved, ApplicationStatus.Approved])(
    'offers "Prepare offer" to a loan officer on a %s case with terms and no offer',
    (status) => {
      expect(toCaseActions({ role: Role.LoanOfficer, status, offer: NO_OFFER })).toMatchObject({ prepareOffer: true, acceptOffer: false });
    },
  );

  it.each([ApplicationStatus.AutoApproved, ApplicationStatus.Approved])(
    'offers the acceptance, and no longer the offer, to a loan officer on a %s case with an offer',
    (status) => {
      expect(toCaseActions({ role: Role.LoanOfficer, status, offer: WITH_OFFER })).toMatchObject({ prepareOffer: false, acceptOffer: true });
    },
  );

  it('offers neither on a case with no amount to offer', () => {
    const noTerms = { offerPrepared: false, hasTermsToOffer: false } as const;

    expect(toCaseActions({ role: Role.LoanOfficer, status: ApplicationStatus.AutoApproved, offer: noTerms })).toMatchObject({
      prepareOffer: false,
      acceptOffer: false,
    });
  });

  it.each([ApplicationStatus.Referred, ApplicationStatus.Recommended, ApplicationStatus.OfferAccepted, ApplicationStatus.Declined])(
    'offers neither to a loan officer on a %s case',
    (status) => {
      expect(toCaseActions({ role: Role.LoanOfficer, status, offer: WITH_OFFER })).toMatchObject({ prepareOffer: false, acceptOffer: false });
      expect(toCaseActions({ role: Role.LoanOfficer, status, offer: NO_OFFER })).toMatchObject({ prepareOffer: false, acceptOffer: false });
    },
  );

  it.each([Role.Approver, Role.LoanOperations, Role.LoanOperationsSupervisor, Role.TenantAdmin])(
    'offers neither to %s',
    (role) => {
      expect(toCaseActions({ role, status: ApplicationStatus.Approved, offer: NO_OFFER })).toMatchObject({ prepareOffer: false, acceptOffer: false });
      expect(toCaseActions({ role, status: ApplicationStatus.Approved, offer: WITH_OFFER })).toMatchObject({ prepareOffer: false, acceptOffer: false });
    },
  );
});

describe('toPricingView', () => {
  const product = { processingFeeRate: toDecimal('2.0000') };

  it('shows the stored grade rate and processing fee rate as strings for a graded case', () => {
    expect(toPricingView(product, { monthlyAddOnRate: toDecimal('1.6000') })).toEqual({
      monthlyAddOnRatePercent: '1.6000',
      processingFeeRatePercent: '2.0000',
    });
  });

  it('is null for a case whose decision has no grade', () => {
    expect(toPricingView(product, null)).toBeNull();
  });
});

describe('offerDifference (loan-offer spec: the offer carries the terms the case was approved on)', () => {
  const request = (amount: string, tenorMonths: number) => ({ amount: toDecimal(amount), tenorMonths });
  const offer = (amount: string, tenorMonths: number) => ({ amount: toDecimal(amount), tenorMonths });

  it('says nothing when the offer is what was requested', () => {
    expect(offerDifference(offer('150000.00', 24), request('150000.00', 24), { amount: '150000.00', tenorMonths: 24 })).toBeNull();
  });

  it('names the verified-income recommendation when the auto-approved amount is lower', () => {
    const difference = offerDifference(offer('280000.00', 24), request('300000.00', 24), { amount: '280000.00', tenorMonths: 24 });

    expect(difference).toEqual({
      requestedAmount: '300000.00',
      requestedTenorMonths: 24,
      amountDiffers: true,
      tenorDiffers: false,
      text: 'Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income.',
    });
  });

  it('calls terms other than the recommended ones a counter-offer', () => {
    const difference = offerDifference(offer('120000.00', 36), request('200000.00', 24), { amount: '150000.00', tenorMonths: 24 });

    expect(difference).toMatchObject({
      amountDiffers: true,
      tenorDiffers: true,
      text: 'Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.',
    });
  });

  it('calls it a counter-offer when the decision recommended no terms at all', () => {
    expect(offerDifference(offer('120000.00', 36), request('200000.00', 24), null)?.text).toBe(
      'Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.',
    );
  });

  it('compares amounts by value, so 150000.0 is 150000.00', () => {
    expect(offerDifference(offer('150000.0', 24), request('150000.00', 24), null)).toBeNull();
  });
});

describe('toOfferView and toAcceptanceView', () => {
  const names = new Map([['u-1', 'Paolo Tan']]);
  const storedOffer = {
    id: 'o-1',
    basis: 'recommended_terms',
    amount: toDecimal('150000.00'),
    tenorMonths: 24,
    grade: 'A',
    monthlyAddOnRate: toDecimal('1.2'),
    processingFeeRate: toDecimal('2'),
    interest: toDecimal('43200'),
    totalOfPayments: toDecimal('193200'),
    processingFee: toDecimal('3000'),
    regularInstalment: toDecimal('8050'),
    finalInstalment: toDecimal('8050'),
    instalmentCount: 24,
    valueDate: '2026-11-28',
    maturityDate: '2028-11-28',
    schedule: [{ instalmentNumber: 1, dueDate: '2026-12-28', instalment: '8050.00', principalPart: '6250.00', interestPart: '1800.00' }],
    quoteProvider: 'Simulated core banking',
    quoteReference: 'SIM-QT-0123456789abcdef',
    simulated: true,
    preparedBy: 'u-1',
    createdAt: new Date('2026-11-28T02:00:00.000Z'),
  } as unknown as Offer;

  it('shows the offer as the core quoted it, with amounts and rates as fixed-scale strings and the simulated label', () => {
    const view = toOfferView(storedOffer, null, names);

    expect(view).toMatchObject({
      amount: '150000.00',
      monthlyAddOnRatePercent: '1.2000',
      processingFeeRatePercent: '2.0000',
      interest: '43200.00',
      totalOfPayments: '193200.00',
      processingFee: '3000.00',
      netProceeds: '147000.00',
      regularInstalment: '8050.00',
      finalInstalment: '8050.00',
      instalmentCount: 24,
      valueDate: '2026-11-28',
      quoteProvider: 'Simulated core banking',
      quoteReference: 'SIM-QT-0123456789abcdef',
      simulated: true,
      preparedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      preparedAt: '2026-11-28T02:00:00.000Z',
      differenceFromRequest: null,
    });
    expect(view.schedule).toEqual(storedOffer.schedule);
  });

  it('shows the acceptance with the applicant, the recorder and the simulated signature', () => {
    const acceptance = {
      id: 'x-1',
      offerId: 'o-1',
      recordedBy: 'u-1',
      signatureReference: 'SIM-ES-0A1B2C3D4E5F',
      signatureProvider: 'Simulated e-signature',
      signedAt: new Date('2026-11-28T03:00:00.000Z'),
    } as unknown as OfferAcceptance;

    expect(toAcceptanceView(acceptance, 'Maria Santos', names)).toEqual({
      id: 'x-1',
      offerId: 'o-1',
      acceptedByName: 'Maria Santos',
      recordedBy: { displayName: 'Paolo Tan', roleLabel: 'Loan officer' },
      signatureReference: 'SIM-ES-0A1B2C3D4E5F',
      signatureProvider: 'Simulated e-signature',
      simulated: true,
      signedAt: '2026-11-28T03:00:00.000Z',
    });
  });
});

describe('toCaseActions: submitBooking (loan-booking spec)', () => {
  it('offers the submit to loan operations on an OFFER_ACCEPTED case with no booking', () => {
    expect(toCaseActions({ role: Role.LoanOperations, status: ApplicationStatus.OfferAccepted, offer: WITH_OFFER }).submitBooking).toBe(true);
  });

  it('does not offer it once a booking exists', () => {
    expect(toCaseActions({ role: Role.LoanOperations, status: ApplicationStatus.OfferAccepted, offer: WITH_OFFER, booking: { makerId: 'u-3', viewerId: 'u-3' } }).submitBooking).toBe(false);
  });

  it.each([ApplicationStatus.Approved, ApplicationStatus.BookingPendingCheck, ApplicationStatus.BookingFailed, ApplicationStatus.Booked, ApplicationStatus.Disbursed])(
    'does not offer it on a %s case',
    (status) => {
      expect(toCaseActions({ role: Role.LoanOperations, status, offer: WITH_OFFER }).submitBooking).toBe(false);
    },
  );

  it.each([Role.LoanOperationsSupervisor, Role.LoanOfficer, Role.Approver, Role.TenantAdmin])('does not offer it to %s', (role) => {
    expect(toCaseActions({ role, status: ApplicationStatus.OfferAccepted, offer: WITH_OFFER }).submitBooking).toBe(false);
  });
});

describe('toCaseActions: checkBooking (loan-booking spec)', () => {
  const byOther = { makerId: 'u-3', viewerId: 'u-5' };

  it('offers the check to a supervisor other than the maker on a BOOKING_PENDING_CHECK case', () => {
    expect(toCaseActions({ role: Role.LoanOperationsSupervisor, status: ApplicationStatus.BookingPendingCheck, offer: WITH_OFFER, booking: byOther }).checkBooking).toBe(true);
  });

  it('does not offer it to the maker, even in the supervisor role', () => {
    const maker = { makerId: 'u-3', viewerId: 'u-3' };
    expect(toCaseActions({ role: Role.LoanOperationsSupervisor, status: ApplicationStatus.BookingPendingCheck, offer: WITH_OFFER, booking: maker }).checkBooking).toBe(false);
  });

  it('does not offer it when the booking is unknown', () => {
    expect(toCaseActions({ role: Role.LoanOperationsSupervisor, status: ApplicationStatus.BookingPendingCheck, offer: WITH_OFFER }).checkBooking).toBe(false);
  });

  it.each([ApplicationStatus.OfferAccepted, ApplicationStatus.BookingFailed, ApplicationStatus.Booked, ApplicationStatus.Disbursed])(
    'does not offer it on a %s case',
    (status) => {
      expect(toCaseActions({ role: Role.LoanOperationsSupervisor, status, offer: WITH_OFFER, booking: byOther }).checkBooking).toBe(false);
    },
  );

  it.each([Role.LoanOperations, Role.LoanOfficer, Role.Approver, Role.TenantAdmin])('does not offer it to %s', (role) => {
    expect(toCaseActions({ role, status: ApplicationStatus.BookingPendingCheck, offer: WITH_OFFER, booking: byOther }).checkBooking).toBe(false);
  });
});

describe('toDetail: loanAccount, disbursement and recordsAgree (loan-disbursement spec)', () => {
  const application = {
    id: 'a-1',
    reference: 'APP-1',
    status: 'DISBURSED',
    version: 9,
    amount: toDecimal('150000'),
    tenorMonths: 24,
    declaredMonthlyIncome: toDecimal('50000'),
    verifiedMonthlyIncome: toDecimal('50000'),
    createdAt: new Date('2026-11-28T01:00:00.000Z'),
  } as unknown as Application;
  const base = {
    application,
    applicant: { id: 'p-1', fullName: 'Maria Santos', customerRef: 'SYN-0001' },
    decision: { inputs: { ageYears: 34 } } as unknown as DecisionView,
    currentDecision: { inputs: { ageYears: 34 } } as unknown as CurrentDecisionView,
    decisionRecords: [],
    consents: [],
    events: [],
    productLabel: 'Personal loan v1',
    recommendations: [],
    approverDecisions: [],
    viewerAuthority: null,
    actions: toCaseActions({ role: Role.LoanOperations, status: ApplicationStatus.Disbursed, offer: { offerPrepared: true, hasTermsToOffer: true } }),
    pricing: null,
    offer: null,
    acceptance: null,
    booking: null,
  };

  it('carries the loan account, the disbursement and the records-agree view it is given', () => {
    const loanAccount = { status: 'unavailable', cause: 'outage', accountNumber: 'SIM-LA-000001' } as const;
    const disbursement = {
      reference: 'SIM-DB-000001',
      accountNumber: 'SIM-LA-000001',
      netAmount: '147000.00',
      processingFeeDeducted: '3000.00',
      destinationAccount: '100200300401',
      disbursedAt: '2026-12-01T10:05:00.000Z',
      provider: 'Simulated disbursement',
      simulated: true,
    } as const;

    const agrees = { agrees: true, differingFields: [], text: 'Agrees' } as const;
    const recordsAgree = { decisionAndOffer: agrees, offerAndLoanAccount: null, payoutAndLoanAccount: agrees } as const;

    const detail = toDetail({ ...base, loanAccount, disbursement, recordsAgree });

    expect(detail.loanAccount).toEqual(loanAccount);
    expect(detail.disbursement).toEqual(disbursement);
    expect(detail.recordsAgree).toEqual(recordsAgree);
    expect(detail.actions).toMatchObject({ retryBooking: false, retryDisbursement: false });
  });

  it('carries null for both when the case has neither', () => {
    const detail = toDetail({ ...base, loanAccount: null, disbursement: null, recordsAgree: null });

    expect(detail.loanAccount).toBeNull();
    expect(detail.disbursement).toBeNull();
    expect(detail.recordsAgree).toBeNull();
  });
});

describe('toCaseActions: retryBooking and retryDisbursement (loan-booking and loan-disbursement specs)', () => {
  const attempt = (sequence: number, kind: 'book' | 'disburse', outcome: 'succeeded' | 'unavailable' | 'rejected' | 'mismatch') => ({
    sequence,
    kind,
    outcome,
    unavailableCause: outcome === 'unavailable' ? ('outage' as const) : null,
    rejectionCode: outcome === 'rejected' ? 'ALREADY_BOOKED' : null,
    mismatchFields: outcome === 'mismatch' ? ['interest'] : null,
  });
  const actions = (role: Role, status: ApplicationStatus, attempts: ReturnType<typeof attempt>[]) =>
    toCaseActions({ role, status, offer: WITH_OFFER, booking: { makerId: 'u-3', viewerId: 'u-3' }, attempts });

  it('offers the booking retry to loan operations on a BOOKING_FAILED case whose latest book attempt was unavailable', () => {
    expect(actions(Role.LoanOperations, ApplicationStatus.BookingFailed, [attempt(1, 'book', 'unavailable')]).retryBooking).toBe(true);
  });

  it.each(['rejected', 'mismatch'] as const)('does not offer the booking retry when the latest book attempt was %s', (outcome) => {
    expect(actions(Role.LoanOperations, ApplicationStatus.BookingFailed, [attempt(1, 'book', outcome)]).retryBooking).toBe(false);
  });

  it('reads the latest book attempt, not the first: a later refusal ends the retry', () => {
    const attempts = [attempt(1, 'book', 'unavailable'), attempt(2, 'book', 'rejected')];
    expect(actions(Role.LoanOperations, ApplicationStatus.BookingFailed, attempts).retryBooking).toBe(false);
  });

  it('offers no booking retry on any other status', () => {
    expect(actions(Role.LoanOperations, ApplicationStatus.BookingPendingCheck, [attempt(1, 'book', 'unavailable')]).retryBooking).toBe(false);
    expect(actions(Role.LoanOperations, ApplicationStatus.Booked, [attempt(1, 'book', 'succeeded')]).retryBooking).toBe(false);
  });

  it('offers the payout retry to loan operations on a BOOKED case with no payout attempt', () => {
    expect(actions(Role.LoanOperations, ApplicationStatus.Booked, [attempt(1, 'book', 'succeeded')]).retryDisbursement).toBe(true);
  });

  it('offers the payout retry when the latest payout attempt was unavailable, even after an earlier one', () => {
    const attempts = [attempt(1, 'book', 'succeeded'), attempt(2, 'disburse', 'unavailable'), attempt(3, 'disburse', 'unavailable')];
    expect(actions(Role.LoanOperations, ApplicationStatus.Booked, attempts).retryDisbursement).toBe(true);
  });

  it.each(['rejected', 'mismatch'] as const)('does not offer the payout retry when the latest payout attempt was %s', (outcome) => {
    const attempts = [attempt(1, 'book', 'succeeded'), attempt(2, 'disburse', outcome)];
    expect(actions(Role.LoanOperations, ApplicationStatus.Booked, attempts).retryDisbursement).toBe(false);
  });

  it('offers no payout retry on any other status', () => {
    expect(actions(Role.LoanOperations, ApplicationStatus.Disbursed, [attempt(1, 'book', 'succeeded'), attempt(2, 'disburse', 'succeeded')]).retryDisbursement).toBe(false);
    expect(actions(Role.LoanOperations, ApplicationStatus.BookingFailed, []).retryDisbursement).toBe(false);
  });

  it.each([Role.LoanOperationsSupervisor, Role.LoanOfficer, Role.Approver, Role.TenantAdmin])('offers neither retry to %s', (role) => {
    expect(actions(role, ApplicationStatus.BookingFailed, [attempt(1, 'book', 'unavailable')]).retryBooking).toBe(false);
    expect(actions(role, ApplicationStatus.Booked, [attempt(1, 'book', 'succeeded')]).retryDisbursement).toBe(false);
  });
});
