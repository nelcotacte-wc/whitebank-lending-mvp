import { ApplicationStatus } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ProgressRow, progressSteps } from './progress-row';

// case-page-layout "The progress row shows where the case is".

afterEach(cleanup);

const summary = (status: ApplicationStatus, review: boolean) => progressSteps(status, review).map((step) => `${step.label}:${step.state}`);

describe('progressSteps', () => {
  it('auto-approved case waiting for the offer: Decision done, Offer current', () => {
    expect(summary(ApplicationStatus.AutoApproved, false)).toEqual(['Decision:done', 'Offer:current', 'Booking:todo', 'Payout:todo']);
  });

  it('referred case waiting for an approver: Review is listed, Decision done, Review current', () => {
    expect(summary(ApplicationStatus.Recommended, false)).toEqual(['Decision:done', 'Review:current', 'Offer:todo', 'Booking:todo', 'Payout:todo']);
    expect(summary(ApplicationStatus.Referred, true)[1]).toBe('Review:current');
  });

  it('booking failed: Booking stopped, Payout not yet reached', () => {
    expect(summary(ApplicationStatus.BookingFailed, false)).toEqual(['Decision:done', 'Offer:done', 'Booking:stopped', 'Payout:todo']);
  });

  it('disbursed: every step done, none current', () => {
    const steps = progressSteps(ApplicationStatus.Disbursed, true);
    expect(steps.map((step) => step.state)).toEqual(['done', 'done', 'done', 'done', 'done']);
  });

  it('auto-declined: only Decision, stopped', () => {
    expect(summary(ApplicationStatus.AutoDeclined, false)).toEqual(['Decision:stopped']);
  });

  it('referred then approved: Review stays, done, and Offer is current', () => {
    expect(summary(ApplicationStatus.Approved, true)).toEqual(['Decision:done', 'Review:done', 'Offer:current', 'Booking:todo', 'Payout:todo']);
  });

  it('declined after review: Review stopped', () => {
    expect(summary(ApplicationStatus.Declined, true)).toEqual(['Decision:done', 'Review:stopped', 'Offer:todo', 'Booking:todo', 'Payout:todo']);
  });

  it('offer accepted and pending check: Booking current; booked: Payout current', () => {
    expect(summary(ApplicationStatus.OfferAccepted, false)).toEqual(['Decision:done', 'Offer:done', 'Booking:current', 'Payout:todo']);
    expect(summary(ApplicationStatus.BookingPendingCheck, false)[2]).toBe('Booking:current');
    expect(summary(ApplicationStatus.Booked, false)).toEqual(['Decision:done', 'Offer:done', 'Booking:done', 'Payout:current']);
  });

  it('a status with no row has no current step', () => {
    for (const status of [ApplicationStatus.Draft, ApplicationStatus.Submitted]) {
      expect(progressSteps(status, false).some((step) => step.state === 'current' || step.state === 'stopped')).toBe(false);
    }
    expect(progressSteps('SOMETHING_NEW' as ApplicationStatus, false).every((step) => step.state === 'todo')).toBe(true);
  });
});

describe('ProgressRow', () => {
  it('names each step state in words and marks the current step', () => {
    render(<ProgressRow status={ApplicationStatus.BookingFailed} wentThroughReview={false} />);
    const list = screen.getByRole('list', { name: 'Case progress' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual(['✓Decision: done', '✓Offer: done', '✕Booking: stopped', 'Payout: not yet reached']);
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([null, null, 'step', null]);
  });

  it('marks the current step with aria-current', () => {
    render(<ProgressRow status={ApplicationStatus.AutoApproved} wentThroughReview={false} />);
    const current = screen.getAllByRole('listitem').filter((item) => item.getAttribute('aria-current') === 'step');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent('Offer: current');
  });

  it('has no current step for a disbursed case', () => {
    render(<ProgressRow status={ApplicationStatus.Disbursed} wentThroughReview={false} />);
    expect(screen.getAllByRole('listitem').some((item) => item.hasAttribute('aria-current'))).toBe(false);
  });
});
