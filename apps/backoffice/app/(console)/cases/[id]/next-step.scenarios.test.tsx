import { ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { NextStep, NextStepCard, nextStepCard } from './next-step';

// case-page-layout "The Next step panel shows only what the role may do".

afterEach(cleanup);

describe('nextStepCard', () => {
  it('Waiting card for a role with nothing to do: a loan officer on a RECOMMENDED case (artboard 4.03)', () => {
    expect(nextStepCard({ status: ApplicationStatus.Recommended, hasActionPanel: false })).toMatchObject({
      kind: 'waiting',
      eyebrow: 'Next step · Approver',
      title: 'Waiting for an approver',
    });
  });

  it('Closed case: every role sees the Closed card on DECLINED, AUTO_DECLINED and DISBURSED (artboards 4.10, 4.21)', () => {
    for (const status of [ApplicationStatus.Declined, ApplicationStatus.AutoDeclined, ApplicationStatus.Disbursed]) {
      expect(nextStepCard({ status, hasActionPanel: false })).toEqual({ kind: 'closed', eyebrow: 'Closed', title: 'Closed', text: 'No further action is needed.' });
    }
  });

  it('is null when the role has an action panel on an open case, for every status', () => {
    for (const status of [
      ApplicationStatus.Referred,
      ApplicationStatus.Recommended,
      ApplicationStatus.Approved,
      ApplicationStatus.OfferAccepted,
      ApplicationStatus.BookingPendingCheck,
      ApplicationStatus.BookingFailed,
      ApplicationStatus.Booked,
    ]) {
      expect(nextStepCard({ status, hasActionPanel: true })).toBeNull();
    }
  });

  const OPEN_WAITING: ReadonlyArray<readonly [string, ApplicationStatus, boolean, string, string]> = [
    ['artboard 4.02 (not in artboards for non-officers)', ApplicationStatus.Referred, false, 'Next step · Loan officer', 'Waiting for a recommendation'],
    ['artboard 4.03', ApplicationStatus.Recommended, false, 'Next step · Approver', 'Waiting for an approver'],
    ['artboard 4.01 (waiting variant)', ApplicationStatus.AutoApproved, false, 'Next step · Loan officer', 'Waiting for an offer'],
    ['artboard 4.01 (waiting variant)', ApplicationStatus.Approved, false, 'Next step · Loan officer', 'Waiting for an offer'],
    ['artboard 4.11 (waiting variant)', ApplicationStatus.AutoApproved, true, 'Next step · Loan officer', 'Waiting for acceptance'],
    ['artboard 4.11 (waiting variant)', ApplicationStatus.Approved, true, 'Next step · Loan officer', 'Waiting for acceptance'],
    ['artboard 4.12', ApplicationStatus.OfferAccepted, false, 'Next step · Loan operations', 'Waiting for booking'],
    ['artboard 4.14 (waiting variant)', ApplicationStatus.BookingPendingCheck, false, 'Next step · Loan operations supervisor', 'Waiting for the booking check'],
    ['artboard 4.17 (waiting variant)', ApplicationStatus.BookingFailed, false, 'Next step · Loan operations', 'Waiting for a retry'],
    ['artboard 4.19 (waiting variant)', ApplicationStatus.Booked, false, 'Next step · Loan operations', 'Waiting for payout'],
  ];

  it.each(OPEN_WAITING)('%s: %s offerPrepared=%s waits as %s, "%s"', (_artboard, status, offerPrepared, eyebrow, title) => {
    expect(nextStepCard({ status, hasActionPanel: false, offerPrepared })).toMatchObject({ kind: 'waiting', eyebrow, title });
  });

  it('has no card for a status with no step (draft, submitted)', () => {
    expect(nextStepCard({ status: ApplicationStatus.Draft, hasActionPanel: false })).toBeNull();
    expect(nextStepCard({ status: ApplicationStatus.Submitted, hasActionPanel: false })).toBeNull();
  });
});

describe('NextStep and NextStepCard', () => {
  it('puts the Next step eyebrow above the panel', () => {
    render(
      <NextStep roleLabel="Loan officer">
        <p>Panel</p>
      </NextStep>,
    );
    expect(screen.getByText('Next step · Loan officer')).toBeVisible();
    expect(screen.getByText('Panel')).toBeVisible();
  });

  it('shows a waiting card with its eyebrow, title and no button', () => {
    const card = nextStepCard({ status: ApplicationStatus.Recommended, hasActionPanel: false });
    if (card === null) throw new Error('expected a card');
    render(<NextStepCard card={card} />);
    expect(screen.getByRole('region', { name: 'Waiting for an approver' })).toHaveTextContent('Next step · Approver');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the Closed card with its text and no button', () => {
    const card = nextStepCard({ status: ApplicationStatus.Declined, hasActionPanel: false });
    if (card === null) throw new Error('expected a card');
    render(<NextStepCard card={card} />);
    expect(screen.getByRole('region', { name: 'Closed' })).toHaveTextContent('No further action is needed.');
    expect(screen.queryByRole('button')).toBeNull();
  });
});
