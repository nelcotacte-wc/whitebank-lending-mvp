import type { ReplayResult as ReplayResultData } from '@whitebank-lending-mvp/core/api';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  joelDisbursedCase,
  joelReferredCase,
  joelReplayMatches,
  NO_CASE_ACTIONS,
  ramonDeclinedCase,
} from '@/test-support/application-fixtures';

// console-ux "The case page is navigable", "Dates and money read the same way everywhere" and "Grades show as a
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

function sectionLinks(): readonly HTMLElement[] {
  return within(screen.getByRole('navigation', { name: 'Case sections' })).getAllByRole('link');
}

afterEach(cleanup);

describe('Case section links', () => {
  it('link to the sections of a disbursed case, and each target is on the page', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    const links = sectionLinks();
    expect(links.map((link) => link.textContent)).toEqual(['Decision', 'Offer', 'Booking', 'Loan account', 'History']);
    for (const link of links) {
      const id = link.getAttribute('href')?.slice(1) ?? '';
      expect(document.getElementById(id), `${link.textContent} target`).not.toBeNull();
    }
    expect(document.getElementById('loan-account-heading')).toHaveTextContent('Loan account');
    expect(screen.getByRole('link', { name: 'Loan account' })).toHaveAttribute('href', '#loan-account-heading');
  });

  it('link a recommended case to the approver panel as its Review section', () => {
    const application = joelReferredCase({ status: 'RECOMMENDED', actions: { ...NO_CASE_ACTIONS, decide: true } });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const review = screen.getByRole('link', { name: 'Review' });
    expect(review).toHaveAttribute('href', '#approver-heading');
    expect(document.getElementById('approver-heading')).not.toBeNull();
  });

  it('list only Decision and History for an auto-declined case', () => {
    render(<CaseDetailView application={ramonDeclinedCase()} idempotencyKey={KEY} />);

    expect(sectionLinks().map((link) => link.textContent)).toEqual(['Decision', 'History']);
  });

  it('use names no other link on the page has', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    const nav = screen.getByRole('navigation', { name: 'Case sections' });
    for (const link of within(nav).getAllByRole('link')) {
      expect(screen.getAllByRole('link', { name: link.textContent ?? '' })).toHaveLength(1);
    }
  });

  it('keep every rule and every schedule line on the page', () => {
    render(<CaseDetailView application={joelDisbursedCase()} idempotencyKey={KEY} />);

    expect(within(screen.getByRole('region', { name: 'Schedule lines' })).getAllByRole('listitem', { hidden: true })).toHaveLength(36);
  });

  it('give the back link a tappable height', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.getByRole('link', { name: 'Back to cases' })).toHaveClass('min-h-touch');
  });
});

describe('Case formats', () => {
  it('writes the header age in years and the decision date as a calendar date', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.getByText('Age', { selector: 'dt' }).nextElementSibling).toHaveTextContent('34 years');
    expect(screen.getByText('Decision date', { selector: 'dt' }).nextElementSibling).toHaveTextContent('3 Mar 2026');
    expect(screen.queryByText('2026-03-03')).not.toBeInTheDocument();
  });

  it('shows the summary score as the number beside the banner score, and the grade as a badge', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByText('Score', { selector: 'dt' }).nextElementSibling).toHaveTextContent('612');
    expect(within(summary).getByRole('img', { name: 'Grade C' })).toBeVisible();
    expect(within(screen.getByRole('region', { name: 'Decision outcome' })).getByText(/Score 612, grade C/)).toBeVisible();
  });

  it('shows "Not scored" in the summary for an unscored case', () => {
    const base = joelReferredCase();
    render(
      <CaseDetailView
        application={{ ...base, actions: NO_CASE_ACTIONS, decision: { ...base.decision, score: null, grade: null } }}
        idempotencyKey={KEY}
      />,
    );

    const summary = screen.getByRole('region', { name: 'Decision summary' });
    expect(within(summary).getByText('Score', { selector: 'dt' }).nextElementSibling).toHaveTextContent('Not scored');
  });

  it('shows the credit bureau monthly obligations in pesos', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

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
