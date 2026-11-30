import { ApplicationStatus, Role } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  bookingAttempt,
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
} from '@/test-support/application-fixtures';

// case-page-layout "The Next step panel shows only what the role may do": a waiting card says what the case really
// waits for, from the status machine (docs/architecture/05) and the API's retry rules.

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
import { retryHelps } from './booking-text';
import { nextStepCard } from './next-step';

const KEY = '66666666-6666-4666-8666-666666666666';

afterEach(cleanup);

describe('Waiting card wording', () => {
  it('an offer-accepted case waits for the booking check, as the real flow runs', () => {
    expect(nextStepCard({ status: ApplicationStatus.OfferAccepted, hasActionPanel: false })).toEqual({
      kind: 'waiting',
      eyebrow: 'Next step · Loan operations',
      title: 'Waiting for booking',
      text: 'Loan operations submits the booking for a check. A supervisor other than the maker checks it, which books the loan and pays out.',
    });
  });

  it('a booked case waits for a retry of the payout, never for a confirmation', () => {
    const card = nextStepCard({ status: ApplicationStatus.Booked, hasActionPanel: false, retryHelps: true });
    expect(card).toMatchObject({ kind: 'waiting', title: 'Waiting for payout', text: 'Loan operations retries the payout.' });
  });

  it('an approved case with no terms to offer says no offer can be prepared, not that an officer will', () => {
    const card = nextStepCard({ status: ApplicationStatus.Approved, hasActionPanel: false, noTermsToOffer: true });
    expect(card).toMatchObject({ kind: 'blocked', title: 'No offer can be prepared' });
    expect(card?.text).not.toMatch(/officer prepares/i);
  });
});

describe('A failed booking or payout shows whether a retry can help', () => {
  it('a booking that was refused is not waiting for a retry: the panel wording says so', () => {
    const application = mariaBookingFailedCase([
      bookingAttempt({ sequence: 1, outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED' }),
    ]);
    render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);

    expect(screen.queryByRole('heading', { name: 'Waiting for a retry' })).not.toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'Booking failed, retry will not help' });
    expect(card).toHaveTextContent('Needs escalation');
    expect(card).toHaveTextContent('A retry will not help. The cause is under Booking failed; escalate this case.');
  });

  it('a booking that got no answer waits for a retry', () => {
    const application = mariaBookingFailedCase([bookingAttempt({ sequence: 1 })]);
    render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} viewerRole={Role.Approver} />);

    expect(screen.getByRole('heading', { name: 'Waiting for a retry' })).toBeVisible();
  });

  it('a payout that was refused cannot be retried, and the card says so plainly', () => {
    const refused = bookingAttempt({
      sequence: 2,
      kind: 'disburse',
      requestKind: 'check',
      outcome: 'rejected',
      unavailableCause: null,
      rejectionCode: 'DESTINATION_CLOSED',
      resultingStatus: 'BOOKED',
    });
    const application = mariaBookedCase([refused]);
    render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);

    expect(screen.queryByRole('heading', { name: 'Waiting for payout' })).not.toBeInTheDocument();
    const card = screen.getByRole('region', { name: 'Payout failed, retry will not help' });
    expect(card).toHaveTextContent('A retry will not help. The cause is under Disbursement; escalate this case.');
  });

  it('a payout that got no answer waits for a retry of the payout', () => {
    const application = mariaBookedCase([payoutUnavailable(2, 'outage', '1')]);
    render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);

    expect(screen.getByRole('heading', { name: 'Waiting for payout' })).toBeVisible();
  });

  it('retryHelps reads the latest attempt: only an unavailable one, or no payout yet, can be retried', () => {
    expect(retryHelps(mariaBookedCase())).toBe(true);
    expect(retryHelps(mariaBookingFailedCase([bookingAttempt({ sequence: 1, outcome: 'mismatch', unavailableCause: null })]))).toBe(false);
  });
});

describe('An approved case with no terms to offer', () => {
  it('tells the loan officer no offer can be prepared', () => {
    render(<CaseDetailView application={mariaApprovedCase({ actions: NO_CASE_ACTIONS })} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);

    expect(screen.getByRole('heading', { name: 'No offer can be prepared' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'No offer can be prepared' })).not.toHaveTextContent(/officer prepares/i);
  });

  it('does not claim that for an offer-accepted case', () => {
    render(<CaseDetailView application={mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS })} idempotencyKey={KEY} viewerRole={Role.LoanOfficer} />);

    expect(screen.queryByRole('heading', { name: 'No offer can be prepared' })).not.toBeInTheDocument();
  });
});

describe('Loan operations see the blocked card, not a Next step, when no retry is possible', () => {
  const refusedPayout = bookingAttempt({
    sequence: 2,
    kind: 'disburse',
    requestKind: 'check',
    outcome: 'rejected',
    unavailableCause: null,
    rejectionCode: 'DESTINATION_CLOSED',
    resultingStatus: 'BOOKED',
  });
  const refusedBooking = bookingAttempt({ sequence: 1, outcome: 'rejected', unavailableCause: null, rejectionCode: 'ALREADY_BOOKED' });

  it('a refused payout shows Needs escalation, no retry button and no Next step eyebrow', () => {
    const application = mariaBookedCase([refusedPayout]);
    render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} viewerRole={Role.LoanOperations} />);

    expect(screen.getByRole('region', { name: 'Payout failed, retry will not help' })).toHaveTextContent('Needs escalation');
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Next step · Loan operations')).not.toBeInTheDocument();
  });

  it('a refused booking shows Needs escalation, no retry button and no Next step eyebrow', () => {
    const application = mariaBookingFailedCase([refusedBooking]);
    render(<CaseDetailView application={{ ...application, actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} viewerRole={Role.LoanOperations} />);

    expect(screen.getByRole('region', { name: 'Booking failed, retry will not help' })).toHaveTextContent('Needs escalation');
    expect(screen.queryByRole('button', { name: /retry/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Next step · Loan operations')).not.toBeInTheDocument();
  });

  it('a booking that can be retried keeps the Next step eyebrow and the retry button', () => {
    const application = mariaBookingFailedCase([bookingAttempt({ sequence: 1 })]);
    render(<CaseDetailView application={{ ...application, actions: CAN_RETRY_BOOKING }} idempotencyKey={KEY} viewerRole={Role.LoanOperations} />);

    expect(screen.getByText('Next step · Loan operations')).toBeVisible();
    expect(screen.getByRole('button', { name: /retry/i })).toBeVisible();
  });

  it('a payout that can be retried keeps the Next step eyebrow and the retry button', () => {
    const application = mariaBookedCase([payoutUnavailable(2, 'outage', '1')]);
    render(<CaseDetailView application={{ ...application, actions: CAN_RETRY_DISBURSEMENT }} idempotencyKey={KEY} viewerRole={Role.LoanOperations} />);

    expect(screen.getByText('Next step · Loan operations')).toBeVisible();
    expect(screen.getByRole('button', { name: /retry/i })).toBeVisible();
  });
});
