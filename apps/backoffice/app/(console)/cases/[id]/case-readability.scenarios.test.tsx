import type { ReplayResult as ReplayResultData } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  joelDisbursedCase,
  joelReferredCase,
  joelReplayMatches,
  NO_CASE_ACTIONS,
} from '@/test-support/application-fixtures';

// case-page-layout (the case page's section links were removed in AIM-33; that requirement moved there), console-ux "Dates and money read the same way everywhere" and "Grades show as a
// badge"; automated-decision "The replay result shows reasons in staff wording".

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
import { ReplayResult } from './replay-result';
import { moneyDetailAmount, serviceDetailText } from './service-detail-text';

const KEY = '44444444-4444-4444-8444-444444444444';

afterEach(cleanup);

describe('The case page', () => {
  it('keeps every schedule line on the Overview', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    expect(within(screen.getByRole('region', { name: 'Schedule lines' })).getAllByRole('listitem', { hidden: true })).toHaveLength(36);
  });

  it('gives the back link a tappable height', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveClass('min-h-touch');
  });
});

describe('Case formats', () => {
  it('writes the header age in years and the decision date as a calendar date', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.getByText('Age', { selector: 'dt' }).nextElementSibling).toHaveTextContent('34 years');
    cleanup();
    render(<CaseDetailView application={joelReferredCase()} tab="record" idempotencyKey={KEY} />);
    expect(screen.getByText('Decision date', { selector: 'dt' }).nextElementSibling).toHaveTextContent('3 Mar 2026');
    expect(screen.queryByText('2026-03-03')).not.toBeInTheDocument();
  });

  it('shows the summary score as the number beside the banner score, and the grade as a badge', () => {
    render(<CaseDetailView application={joelReferredCase()} tab="decision" idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByText('Score', { selector: 'dt' }).nextElementSibling).toHaveTextContent('612');
    expect(within(summary).getByRole('img', { name: 'Grade C' })).toBeVisible();
    cleanup();
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);
    expect(within(screen.getByRole('region', { name: 'Decision outcome' })).getByText(/Score 612, grade C/)).toBeVisible();
  });

  it('shows "Not scored" in the summary for an unscored case', () => {
    const base = joelReferredCase();
    render(
      <CaseDetailView
        application={{ ...base, actions: NO_CASE_ACTIONS, decision: { ...base.decision, score: null, grade: null } }}
        tab="decision"
        idempotencyKey={KEY}
      />,
    );

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByText('Score', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Not scored');
  });

  it('shows the credit bureau monthly obligations in pesos', () => {
    render(<CaseDetailView application={joelReferredCase()} tab="decision" idempotencyKey={KEY} />);

    expect(screen.getByText('Monthly obligations', { selector: 'dt' }).nextElementSibling).toHaveTextContent('₱12,000.00');
  });
});

describe('Service result detail values', () => {
  it('treats only a money key holding a decimal string as money', () => {
    expect(moneyDetailAmount('monthlyObligations', '12000.00')).toBe('12000.00');
    expect(moneyDetailAmount('monthlyObligations', 'n/a')).toBeNull();
    expect(moneyDetailAmount('reference', '12000.00')).toBeNull();
    expect(moneyDetailAmount('tradeLines', 6)).toBeNull();
  });

  it('shows the other values as they arrived, with flags as Yes or No', () => {
    expect(serviceDetailText('thin')).toBe('thin');
    expect(serviceDetailText(6)).toBe('6');
    expect(serviceDetailText(false)).toBe('No');
  });
});

describe('Replay result reasons', () => {
  const storedReasons = joelReferredCase().decision.reasons;

  it('shows each replayed code with the staff wording of the stored reason, not a comma-separated list', () => {
    render(<ReplayResult result={joelReplayMatches()} storedReasons={storedReasons} />);

    const result = screen.getByRole('region', { name: 'Replay result' });
    const reasons = within(within(result).getByText('Reason codes').parentElement as HTMLElement);
    expect(reasons.getByText('REF_THIN_FILE').parentElement).toHaveTextContent('Thin credit bureau file: 1 trade line.');
    expect(reasons.getByText('REF_SCORE_BAND').parentElement).toHaveTextContent('Score 612 is in the referral band (600–699).');
    expect(result).not.toHaveTextContent('REF_THIN_FILE, REF_SCORE_BAND');
  });

  it('shows a replayed code with no stored reason on its own, and still reports the difference', () => {
    const matching = joelReplayMatches();
    const result: ReplayResultData = {
      ...matching,
      matches: false,
      replayed: { ...matching.stored, reasonCodes: ['REF_DTI'] },
      differences: [{ field: 'reasonCodes', stored: 'REF_THIN_FILE, REF_SCORE_BAND', replayed: 'REF_DTI' }],
    };
    render(<ReplayResult result={result} storedReasons={storedReasons} />);

    const replayed = within(screen.getByRole('region', { name: 'Replay result' }));
    expect(replayed.getByText('REF_DTI').parentElement).toHaveTextContent(/^REF_DTI$/);
    expect(replayed.getByText('Replay does not match the stored decision')).toBeVisible();
    expect(replayed.getByText('Replayed: REF_DTI')).toBeVisible();
  });

  it('shows the replayed grade as a badge', () => {
    render(<ReplayResult result={joelReplayMatches()} storedReasons={storedReasons} />);

    expect(within(screen.getByRole('region', { name: 'Replay result' })).getByRole('img', { name: 'Grade C' })).toBeVisible();
  });
});
