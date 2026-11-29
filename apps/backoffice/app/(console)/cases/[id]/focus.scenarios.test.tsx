import type { ApplicationDetail, ApplicationSummary, RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookingAttempt,
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  CAN_SUBMIT_BOOKING,
  joelDisbursedCase,
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  MARIA_OFFER,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// console-ux "Focus is visible on every link and control", on the whole case page for each state the console
// shows: every link, button, field, select, checkbox and radio that a keyboard can reach carries the shared ring.
// jsdom paints no focus, so the ring classes are the proxy; the ring colour is measured in styles.contrast.test.ts.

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

import { CaseListView } from '../case-list-view';
import { CaseDetailView } from './case-detail-view';

const KEY = '33333333-3333-4333-8333-333333333333';
const RING = ['focus-visible:ring-2', 'focus-visible:ring-ring', 'focus-visible:ring-offset-2'] as const;
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([type="hidden"]):not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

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

function focusable(): Element[] {
  return [...document.querySelectorAll(FOCUSABLE)];
}

function withoutRing(): string[] {
  return focusable()
    .filter((element) => !RING.every((name) => element.classList.contains(name)))
    .map((element) => `<${element.tagName.toLowerCase()}> ${element.getAttribute('aria-label') ?? element.textContent?.trim().slice(0, 40)}`);
}

function recommended(): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: WITHIN,
    actions: { ...NO_CASE_ACTIONS, decide: true },
  });
}

const SCENES: readonly (readonly [string, () => ApplicationDetail])[] = [
  ['an auto-declined case', () => ramonDeclinedCase()],
  ['an auto-approved case with the offer to prepare', () => mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } })],
  ['an offer to accept', () => mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } })],
  ['a referred case with the recommendation form', () => joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } })],
  ["a recommended case with the approver's decision", recommended],
  ['an accepted offer with the booking form', () => mariaOfferAcceptedCase({ actions: CAN_SUBMIT_BOOKING })],
  ['a booking pending its check', () => mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING })],
  ['a failed booking with its retry', () => mariaBookingFailedCase([bookingAttempt({ sequence: 1 })], { actions: CAN_RETRY_BOOKING })],
  ['a booked case with its payout retry', () => mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)], { actions: CAN_RETRY_DISBURSEMENT })],
  ['a disbursed case with its schedule', () => joelDisbursedCase()],
];

afterEach(cleanup);

describe('console-ux: Keyboard focus on a text link (the whole case page)', () => {
  it.each(SCENES)('%s: every control a keyboard reaches carries the ring', (_name, build) => {
    render(<CaseDetailView application={build()} idempotencyKey={KEY} />);

    expect(focusable().length).toBeGreaterThan(1);
    expect(withoutRing()).toEqual([]);
  });

  it("the approver's open confirmation adds only controls with the ring", () => {
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);
    const before = focusable().length;

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    expect(focusable().length).toBeGreaterThan(before);
    expect(withoutRing()).toEqual([]);
  });

  it("the recommendation form's revealed counter-offer fields carry the ring", () => {
    render(<CaseDetailView application={joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } })} idempotencyKey={KEY} />);

    fireEvent.click(screen.getByRole('radio', { name: 'Counter-offer' }));

    expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveClass(...RING);
    expect(screen.getByLabelText('Reason (required)')).toHaveClass(...RING);
    expect(screen.getByLabelText('Note (required)')).toHaveClass(...RING);
    expect(withoutRing()).toEqual([]);
  });
});

describe('console-ux: Keyboard focus on a text link (the case list)', () => {
  const SUMMARY: ApplicationSummary = {
    id: '22222222-2222-4222-8222-222222222222',
    reference: 'APP-1002',
    applicantName: 'Joel Reyes',
    customerReference: 'SYN-0002',
    amount: '200000.00',
    tenorMonths: 24,
    status: 'REFERRED',
    grade: 'C',
    firstReason: 'Debt-to-income 43% is above 40%.',
    createdAt: '2026-11-28T02:00:00+00:00',
  };

  it.each(['loan_officer', 'approver', 'loan_operations', 'loan_operations_supervisor'] as const)(
    'for the %s: the case links, the tabs and the New application button carry the ring',
    (role) => {
      render(<CaseListView cases={[SUMMARY]} role={role} exceptions={undefined} notice="Case returned to the loan officer." />);

      expect(focusable().length).toBeGreaterThan(1);
      expect(withoutRing()).toEqual([]);
    },
  );
});
