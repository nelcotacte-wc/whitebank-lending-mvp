import type { RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase, NO_CASE_ACTIONS, ramonDeclinedCase } from '@/test-support/application-fixtures';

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

// console-ux "Grades show as a badge".

const KEY = '44444444-4444-4444-8444-444444444444';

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
const RINA: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };

afterEach(cleanup);

describe('Grade badge in the decision summary', () => {
  it('shows the Grade value as a badge "C" named "Grade C" while the banner still reads "Score 612, grade C"', () => {
    render(<CaseDetailView application={{ ...joelReferredCase(), actions: NO_CASE_ACTIONS }} tab="decision" idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    const value = within(summary).getByText('Grade', { selector: 'dt' }).nextElementSibling as HTMLElement;
    expect(within(value).getByRole('img', { name: 'Grade C' })).toHaveTextContent('C');
    cleanup();
    render(<CaseDetailView application={{ ...joelReferredCase(), actions: NO_CASE_ACTIONS }} idempotencyKey={KEY} />);
    expect(within(screen.getByRole('region', { name: 'Decision outcome' })).getByText('Score 612, grade C')).toBeVisible();
  });

  it('shows a dash, not a badge, when there is no grade', () => {
    render(<CaseDetailView application={{ ...ramonDeclinedCase(), actions: NO_CASE_ACTIONS }} tab="decision" idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('Grades inside sentences stay text', () => {
  function renderRecommended() {
    const application = joelReferredCase({
      status: 'RECOMMENDED',
      recommendations: [COUNTER_OFFER],
      viewerAuthority: RINA,
      actions: { ...NO_CASE_ACTIONS, decide: true },
      pricing: { monthlyAddOnRatePercent: '1.6000', processingFeeRatePercent: '2.0000' },
    });
    return render(<CaseDetailView application={application} idempotencyKey={KEY} />);
  }

  it('keeps the score line as plain text, with no badge in the banner', () => {
    renderRecommended();

    const banner = screen.getByRole('region', { name: 'Decision outcome' });
    expect(within(banner).getByText('Score 612, grade C').children).toHaveLength(0);
    expect(within(banner).queryByRole('img')).not.toBeInTheDocument();
  });

  it('keeps the authority line as plain text', () => {
    renderRecommended();

    const line = screen.getByText('Your authority: up to ₱250,000.00 for grades A, B, C');
    expect(line.children).toHaveLength(0);
  });

  it('keeps the approval confirmation as plain text', () => {
    renderRecommended();

    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));

    expect(screen.getByRole('dialog', { name: 'Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?' })).toBeVisible();
  });
});
