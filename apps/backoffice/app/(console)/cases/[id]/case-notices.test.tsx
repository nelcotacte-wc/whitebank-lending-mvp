import type { ApplicationDetail, ApproverDecisionView, RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { startTransition, useActionState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaDisbursedCase,
  mariaPendingCheckCase,
  payoutUnavailable,
} from '@/test-support/application-fixtures';

// console-ux "Every consequential action ends with a status notice": the notice survives the revalidation that
// replaces the acting panel, a refusal shows none, and no notice adds a role="alert".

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

import { approverDecisionAction } from './actions';
import { CaseDetailView } from './case-detail-view';
import { CaseNotices, useReportingAction } from './case-notices';
import { INITIAL_REVIEW_STATE, type ReviewActionState } from './review-state';

const decide = vi.mocked(approverDecisionAction);

const KEY = '33333333-3333-4333-8333-333333333333';
const APPROVED_NOTICE = 'Approved ₱120,000.00 over 36 months. The loan officer prepares the offer next.';

const NO_ACTIONS = { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] } as const;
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

function recommended(): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: WITHIN,
    actions: { ...NO_ACTIONS, decide: true },
  });
}

function approved(): ApplicationDetail {
  return joelReferredCase({
    status: 'APPROVED',
    version: 5,
    recommendations: [COUNTER_OFFER],
    approverDecisions: [APPROVAL],
    viewerAuthority: null,
    actions: NO_ACTIONS,
  });
}

function alertCount(): number {
  return screen.queryAllByRole('alert').length;
}

/** The notice region is the one live region with no panel around it; it is empty until a notice exists. */
function noticeRegions(): HTMLElement[] {
  return screen.getAllByRole('status').filter((region) => region.closest('section') === null);
}

function approve(): void {
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
  fireEvent.click(screen.getByRole('button', { name: 'Confirm approval' }));
}

beforeEach(() => {
  decide.mockReset();
});
afterEach(cleanup);

describe('CaseNotices', () => {
  it('is a live region from the first render and empty until an action succeeds', () => {
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);

    const regions = noticeRegions();
    expect(regions).toHaveLength(1);
    expect(regions[0]).toBeEmptyDOMElement();
  });

  it('keeps the notice after the acting panel is replaced by the refreshed case', async () => {
    decide.mockResolvedValue(INITIAL_REVIEW_STATE);
    const { rerender } = render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);
    const alertsBefore = alertCount();
    const region = noticeRegions()[0] as HTMLElement;

    approve();
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    // The page revalidates: a new detail arrives, the approver panel is gone.
    rerender(<CaseDetailView application={approved()} idempotencyKey="44444444-4444-4444-8444-444444444444" />);

    await waitFor(() => expect(region).toHaveTextContent(APPROVED_NOTICE));
    expect(screen.queryByRole('region', { name: 'Your decision' })).not.toBeInTheDocument();
    expect(noticeRegions()[0]).toBe(region);
    expect(alertCount()).toBe(alertsBefore);
  });

  it('shows no notice when the API refuses the action, and keeps the panel error', async () => {
    decide.mockResolvedValue({
      fieldErrors: [],
      problem: { message: 'This case was changed by someone else. Reload the case to see its current state.', reload: true },
    });
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);
    const alertsBefore = alertCount();

    approve();

    const panel = await screen.findByRole('region', { name: 'Your decision' });
    await waitFor(() => expect(within(panel).getByRole('alert')).toHaveTextContent('changed by someone else'));
    expect(noticeRegions()[0]).toBeEmptyDOMElement();
    expect(alertCount()).toBe(alertsBefore + 1);
  });

  it('words the notice from the refreshed case: nothing is shown while the case is still the old one', async () => {
    decide.mockResolvedValue(INITIAL_REVIEW_STATE);
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);

    approve();
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));

    expect(screen.queryByText(APPROVED_NOTICE)).not.toBeInTheDocument();
  });

  it('renders its panels around one empty live region when nothing was reported', () => {
    render(
      <CaseNotices detail={approved()}>
        <p>Panels</p>
      </CaseNotices>,
    );

    expect(screen.getByText('Panels')).toBeVisible();
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });
});

// A notice belongs to the case state it was reported against (design D6). These drive CaseNotices through
// useReportingAction directly, so the case can change without an action by this person.

const SUCCEEDS = vi.fn<() => Promise<ReviewActionState>>();

function Trigger({ action }: { readonly action: () => Promise<ReviewActionState> }) {
  const [, run] = useActionState(useReportingAction(action, 'check-booking'), INITIAL_REVIEW_STATE);
  return (
    <button type="button" onClick={() => startTransition(() => run(new FormData()))}>
      Check
    </button>
  );
}

function panels(detail: ApplicationDetail) {
  return (
    <CaseNotices detail={detail}>
      <Trigger action={SUCCEEDS} />
    </CaseNotices>
  );
}

describe('CaseNotices pins a notice to the case it was reported against', () => {
  const BOOKED_NOTICE = `Booked as ${MARIA_ACCOUNT_NUMBER}. The payout did not go through. See Disbursement.`;
  const PAID_OUT_NOTICE = `Booked as ${MARIA_ACCOUNT_NUMBER} and paid out.`;

  beforeEach(() => {
    SUCCEEDS.mockReset().mockResolvedValue(INITIAL_REVIEW_STATE);
  });

  it('shows no notice while the case is still the one the action started from, then words it from the refreshed case', async () => {
    const { rerender } = render(panels(mariaBookingFailedCase([])));

    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(SUCCEEDS).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('status')).toBeEmptyDOMElement();

    rerender(panels(bookedWithFailedPayout()));

    expect(screen.getByRole('status')).toHaveTextContent(BOOKED_NOTICE);
  });

  it('drops the notice, rather than re-wording it, when the case changes without a new action by this person', async () => {
    const { rerender } = render(panels(mariaBookingFailedCase([])));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(SUCCEEDS).toHaveBeenCalledTimes(1));
    rerender(panels(bookedWithFailedPayout()));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(BOOKED_NOTICE));

    // Someone else retries the payout; this person reloads and the case is now paid out.
    rerender(panels(mariaDisbursedCase()));

    await waitFor(() => expect(screen.getByRole('status')).toBeEmptyDOMElement());
    expect(screen.queryByText(PAID_OUT_NOTICE)).not.toBeInTheDocument();
  });

  it('keeps the notice across a re-render of the same case', async () => {
    const { rerender } = render(panels(mariaBookingFailedCase([])));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(SUCCEEDS).toHaveBeenCalledTimes(1));
    rerender(panels(bookedWithFailedPayout()));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(BOOKED_NOTICE));

    rerender(panels(bookedWithFailedPayout()));

    expect(screen.getByRole('status')).toHaveTextContent(BOOKED_NOTICE);
  });
});

describe('CaseNotices tone: a failure is not shown as a success', () => {
  beforeEach(() => {
    SUCCEEDS.mockReset().mockResolvedValue(INITIAL_REVIEW_STATE);
  });

  async function noticeAfterCheck(before: ApplicationDetail, after: ApplicationDetail): Promise<HTMLElement> {
    const { rerender } = render(panels(before));
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(SUCCEEDS).toHaveBeenCalledTimes(1));
    rerender(panels(after));
    return screen.getByRole('status');
  }

  it('shows "The booking did not go through" in the destructive tone, still as role=status', async () => {
    const notice = await noticeAfterCheck(mariaPendingCheckCase(), mariaBookingFailedCase([]));

    expect(notice).toHaveTextContent('The booking did not go through. See Booking failed.');
    expect(notice).toHaveClass('border-destructive', 'bg-destructive-soft');
    expect(notice).not.toHaveClass('bg-success-soft');
    expect(notice).not.toHaveAttribute('role', 'alert');
    // Colour is not the only sign: the notice carries an icon, hidden from a screen reader.
    expect(notice.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('shows "The payout did not go through" in the warning tone, still as role=status', async () => {
    const notice = await noticeAfterCheck(mariaBookingFailedCase([]), bookedWithFailedPayout());

    expect(notice).toHaveTextContent('The payout did not go through. See Disbursement.');
    expect(notice).toHaveClass('border-warning', 'bg-warning-soft');
    expect(notice).not.toHaveClass('bg-success-soft');
    expect(notice).toHaveAttribute('role', 'status');
    expect(notice.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });

  it('keeps the success tone for a booking that paid out', async () => {
    const notice = await noticeAfterCheck(mariaPendingCheckCase(), mariaDisbursedCase());

    expect(notice).toHaveTextContent('and paid out.');
    expect(notice).toHaveClass('border-success', 'bg-success-soft');
    expect(notice.querySelector('svg')).toBeNull();
  });
});

function bookedWithFailedPayout(): ApplicationDetail {
  return mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)]);
}
