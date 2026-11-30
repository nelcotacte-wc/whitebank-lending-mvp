import {
  type ApplicationDetail,
  type ApproverDecisionView,
  type RecommendationView,
  REVIEW_MESSAGES,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Select } from '@whitebank-lending-mvp/ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { joelReferredCase } from '@/test-support/application-fixtures';

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { approverDecisionAction, recommendAction } from './actions';
import { ApproverPanel } from './approver-panel';
import { CaseDetailView } from './case-detail-view';
import { RecommendationPanel } from './recommendation-panel';
import { INITIAL_REVIEW_STATE, type ReviewActionState } from './review-state';

const recommend = vi.mocked(recommendAction);
const decide = vi.mocked(approverDecisionAction);

const KEY = '33333333-3333-4333-8333-333333333333';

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

const WITHIN: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };

function referred(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({ actions: { recommend: true, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] }, ...overrides });
}

function recommended(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: WITHIN,
    actions: { recommend: false, decide: true, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] },
    ...overrides,
  });
}

/** The user-event package is not a dependency of this app, so the tests drive the DOM with fireEvent. */
function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function type(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

function select(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

function sentFields(call: unknown[] | undefined): Record<string, string> {
  const data = call?.[1];
  expect(data).toBeInstanceOf(FormData);
  return Object.fromEntries([...(data as FormData).entries()].map(([name, value]) => [name, typeof value === 'string' ? value : value.name]));
}

beforeEach(() => {
  recommend.mockReset();
  decide.mockReset();
  recommend.mockResolvedValue(INITIAL_REVIEW_STATE);
  decide.mockResolvedValue(INITIAL_REVIEW_STATE);
});
afterEach(cleanup);

describe('RecommendationPanel', () => {
  it('shows the automated recommendation and the three choices, with nothing chosen', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    expect(screen.getByText('₱160,000.00 over 24 months')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Approve' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Counter-offer' })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: 'Decline' })).not.toBeChecked();
    expect(screen.queryByLabelText(/Reason/)).not.toBeInTheDocument();
  });

  it('prefills a counter-offer with the recommended terms', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    click(screen.getByRole('radio', { name: 'Counter-offer' }));

    expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveValue('160000.00');
    expect(screen.getByLabelText('Counter-offer tenor (months)')).toHaveValue('24');
  });

  it('shows the reason and note as required, with the message that it differs, for a decline', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    click(screen.getByRole('radio', { name: 'Decline' }));

    expect(screen.getByText(REVIEW_MESSAGES.overrideReasonRequired)).toBeVisible();
    expect(screen.getByLabelText('Reason (required)')).toBeRequired();
    expect(screen.getByLabelText('Note (required)')).toBeVisible();
    expect(screen.queryByLabelText('Counter-offer amount (PHP)')).not.toBeInTheDocument();
  });

  it('shows no reason fields for an approval, and only an optional note', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    click(screen.getByRole('radio', { name: 'Approve' }));

    expect(screen.queryByLabelText(/Reason/)).not.toBeInTheDocument();
    expect(screen.getByLabelText('Note (optional)')).toBeVisible();
  });

  it('cannot approve when there are no recommended terms', () => {
    const application = referred();
    render(
      <RecommendationPanel
        application={{ ...application, decision: { ...application.decision, recommendedTerms: { amount: null, tenorMonths: 24, note: 'Verified income supports less than the product minimum.' } } }}
        idempotencyKey={KEY}
      />,
    );

    expect(screen.getByRole('radio', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByText(REVIEW_MESSAGES.noRecommendedTerms)).toBeVisible();
  });

  it('asks for a reason and a note next to their fields and sends nothing while they are missing', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    click(screen.getByRole('radio', { name: 'Counter-offer' }));

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    expect(screen.getByLabelText('Reason (required)')).toHaveAccessibleDescription('Choose a reason.');
    expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription('Enter a note.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(recommend).not.toHaveBeenCalled();
  });

  it('explains the override once and keeps the entered terms when the reason and note are missing (referral-recommendation: Counter-offer with no reason and no note)', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    click(screen.getByRole('radio', { name: 'Counter-offer' }));
    type(screen.getByLabelText('Counter-offer amount (PHP)'), '120000');

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    expect(screen.getByLabelText('Reason (required)')).toHaveAccessibleDescription('Choose a reason.');
    expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription('Enter a note.');
    expect(screen.getAllByText(REVIEW_MESSAGES.overrideReasonRequired)).toHaveLength(1);
    expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveValue('120000');
    expect(recommend).not.toHaveBeenCalled();
  });

  it('names only the note when a decline has a reason but no note (referral-recommendation: Only the note is missing)', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    click(screen.getByRole('radio', { name: 'Decline' }));
    select(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    expect(screen.getByLabelText('Note (required)')).toHaveAccessibleDescription('Enter a note.');
    expect(screen.getByLabelText('Reason (required)')).not.toHaveAccessibleDescription('Choose a reason.');
    expect(screen.queryByText('Choose a reason.')).not.toBeInTheDocument();
    expect(recommend).not.toHaveBeenCalled();
  });

  it('shows the invalid reason select with the shared field class and its message directly below (console-ux: Same invalid select on two forms)', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    click(screen.getByRole('radio', { name: 'Decline' }));

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    const reason = screen.getByLabelText('Reason (required)');
    const shared = render(<Select aria-invalid="true" aria-label="shared" />).getByLabelText('shared');
    expect(reason).toHaveAttribute('aria-invalid', 'true');
    expect(reason.className).toBe(shared.className);
    expect(reason.nextElementSibling).toHaveTextContent('Choose a reason.');
  });

  it('makes the decision radio group fill its card (console-ux: Fieldsets fill their card)', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    expect(screen.getByRole('group', { name: 'Your recommendation' })).toHaveClass('w-full', 'min-w-0');
  });

  function fillCounterOffer() {
    click(screen.getByRole('radio', { name: 'Counter-offer' }));
    type(screen.getByLabelText('Counter-offer amount (PHP)'), '120000');
    type(screen.getByLabelText('Counter-offer tenor (months)'), '36');
    select(screen.getByLabelText('Reason (required)'), 'RVW_AFFORDABILITY');
    type(screen.getByLabelText('Note (required)'), 'Lower instalment fits his take-home pay.');
  }

  it('asks for confirmation, and cancelling sends nothing and keeps the entries', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    fillCounterOffer();

    click(screen.getByRole('button', { name: 'Send recommendation' }));
    const dialog = screen.getByRole('dialog', { name: 'Send this recommendation?' });
    expect(within(dialog).getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
    click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(recommend).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveValue('120000');
    expect(screen.getByLabelText('Counter-offer tenor (months)')).toHaveValue('36');
    expect(screen.getByLabelText('Note (required)')).toHaveValue('Lower instalment fits his take-home pay.');
    expect(screen.getByRole('button', { name: 'Send recommendation' })).toHaveFocus();
  });

  it('sends the key, the version and the entries once the confirmation is accepted', async () => {
    const application = referred();
    render(<RecommendationPanel application={application} idempotencyKey={KEY} />);
    fillCounterOffer();

    click(screen.getByRole('button', { name: 'Send recommendation' }));
    click(screen.getByRole('button', { name: 'Confirm recommendation' }));

    await waitFor(() => expect(recommend).toHaveBeenCalledTimes(1));
    expect(sentFields(recommend.mock.calls[0])).toEqual({
      idempotencyKey: KEY,
      applicationId: application.id,
      version: String(application.version),
      decision: 'counter_offer',
      amount: '120000',
      tenorMonths: '36',
      reasonCode: 'RVW_AFFORDABILITY',
      note: 'Lower instalment fits his take-home pay.',
    });
  });

  it('shows the API field errors next to their fields and keeps the entries', async () => {
    const refused: ReviewActionState = {
      fieldErrors: [{ field: 'amount', message: "A counter-offer can't be more than the amount requested (₱200,000.00)." }],
      problem: null,
    };
    recommend.mockResolvedValue(refused);
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    fillCounterOffer();

    click(screen.getByRole('button', { name: 'Send recommendation' }));
    click(screen.getByRole('button', { name: 'Confirm recommendation' }));

    await waitFor(() =>
      expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveAccessibleDescription(
        "A counter-offer can't be more than the amount requested (₱200,000.00).",
      ),
    );
    expect(screen.getByLabelText('Counter-offer amount (PHP)')).toHaveValue('120000');
    expect(screen.getByLabelText('Note (required)')).toHaveValue('Lower instalment fits his take-home pay.');
  });

  it('shows earlier recommendations and an approver return note on a case sent back', () => {
    const application = referred({
      recommendations: [COUNTER_OFFER],
      approverDecisions: [
        {
          id: '7e000000-0000-4000-8000-000000004001',
          recommendationId: COUNTER_OFFER.id,
          decision: 'return',
          amount: null,
          tenorMonths: null,
          grade: null,
          authority: null,
          reasonCode: null,
          reasonText: null,
          note: 'Please re-check the income.',
          approver: { displayName: 'Ben Castro', roleLabel: 'Approver' },
          createdAt: '2026-03-02T04:00:00.000Z',
        },
      ],
    });
    render(<RecommendationPanel application={application} idempotencyKey={KEY} />);

    expect(screen.getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
    expect(screen.getByText('Note: Please re-check the income.')).toBeVisible();
  });
});

describe('ApproverPanel', () => {
  it('shows the recommendation, how it differs, and the approver authority', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(screen.getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
    expect(screen.getByText('Differs from the automated recommendation (₱160,000.00 over 24 months)')).toBeVisible();
    expect(screen.getByText("Affordability: a lower instalment fits the applicant's income.", { selector: 'p' })).toBeVisible();
    expect(screen.getByText('Note: Lower instalment fits his take-home pay.')).toBeVisible();
    expect(screen.getByText('Your authority: up to ₱250,000.00 for grades A, B, C')).toBeVisible();
    expect(screen.getByText('This case is within your authority')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('makes Approve unavailable with the reason when the authority does not cover the case', () => {
    const reason = '₱480,000.00 is above your approval authority of ₱250,000.00.';
    render(
      <ApproverPanel application={recommended({ viewerAuthority: { ...WITHIN, covers: false, reason } })} idempotencyKey={KEY} monthlyRatePercent={null} />,
    );

    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Approve' })).toHaveAccessibleDescription(`Approve is unavailable. ${reason}`);
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Return to loan officer' })).toBeEnabled();
    expect(screen.queryByText('This case is within your authority')).not.toBeInTheDocument();
  });

  it('says so when no authority is recorded', () => {
    render(
      <ApproverPanel
        application={recommended({ viewerAuthority: { maxAmount: null, grades: [], covers: false, reason: REVIEW_MESSAGES.noAuthority } })}
        idempotencyKey={KEY}
        monthlyRatePercent={null}
      />,
    );

    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getAllByText(REVIEW_MESSAGES.noAuthority.replace(/\.$/, ''), { exact: false }).length).toBeGreaterThan(0);
  });

  it('asks before approving, with the terms and grade, and sends nothing until confirmed', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent="1.6000" />);

    click(screen.getByRole('button', { name: 'Approve' }));

    const dialog = screen.getByRole('dialog', { name: 'Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?' });
    expect(decide).not.toHaveBeenCalled();
    click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(decide).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('sends the approval with the key and the version once confirmed', async () => {
    const application = recommended();
    render(<ApproverPanel application={application} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Approve' }));
    click(screen.getByRole('button', { name: 'Confirm approval' }));

    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(sentFields(decide.mock.calls[0])).toMatchObject({
      idempotencyKey: KEY,
      applicationId: application.id,
      version: String(application.version),
      decision: 'approve',
    });
  });

  it('needs a reason and a note to decline, and a note to return', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Decline' }));
    expect(screen.getByLabelText('Reason (required to decline)')).toHaveAccessibleDescription(REVIEW_MESSAGES.reasonCodeRequired);
    expect(screen.getByLabelText('Note (required to decline or return)')).toHaveAccessibleDescription(REVIEW_MESSAGES.noteRequired);
    click(screen.getByRole('button', { name: 'Return to loan officer' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(decide).not.toHaveBeenCalled();
  });

  it('declines behind a confirmation that shows the reason and the note', async () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);
    select(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
    type(screen.getByLabelText('Note (required to decline or return)'), 'Outside policy.');

    click(screen.getByRole('button', { name: 'Decline' }));
    const dialog = screen.getByRole('dialog', { name: 'Decline ₱120,000.00 over 36 months, grade C?' });
    expect(within(dialog).getByText('Note: Outside policy.')).toBeVisible();
    click(within(dialog).getByRole('button', { name: 'Confirm decline' }));

    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(sentFields(decide.mock.calls[0])).toMatchObject({ decision: 'decline', reasonCode: 'RVW_POLICY', note: 'Outside policy.' });
  });

  it('returns behind a confirmation, sending the note', async () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);
    type(screen.getByLabelText('Note (required to decline or return)'), 'Please re-check the income.');

    click(screen.getByRole('button', { name: 'Return to loan officer' }));
    click(screen.getByRole('button', { name: 'Confirm return' }));

    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(sentFields(decide.mock.calls[0])).toMatchObject({ decision: 'return', note: 'Please re-check the income.' });
  });

  it('shows a lost race with the plain message and a Reload control', async () => {
    decide.mockResolvedValue({ fieldErrors: [], problem: { message: REVIEW_MESSAGES.caseChanged, reload: true } });
    const application = recommended();
    render(<ApproverPanel application={application} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Approve' }));
    click(screen.getByRole('button', { name: 'Confirm approval' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This case was changed by someone else. Reload the case to see its current state.');
    expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${application.id}`);
  });
});

describe('CaseDetailView panels', () => {
  it('shows the recommendation panel only when the viewer may recommend', () => {
    render(<CaseDetailView application={referred()} idempotencyKey={KEY} />);

    expect(screen.getByRole('region', { name: 'Your recommendation' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Your decision' })).not.toBeInTheDocument();
  });

  it('shows the approver panel only when the viewer may decide', () => {
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);

    expect(screen.getByRole('region', { name: 'Your decision' })).toBeVisible();
    expect(screen.queryByRole('region', { name: 'Your recommendation' })).not.toBeInTheDocument();
  });

  it('reads the case pricing into the approval confirmation', () => {
    const application = recommended({ pricing: { monthlyAddOnRatePercent: '1.6000', processingFeeRatePercent: '2.0000' } });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    click(screen.getByRole('button', { name: 'Approve' }));

    expect(screen.getByRole('dialog', { name: 'Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?' })).toBeVisible();
  });

  it('leaves the rate out of the confirmation when the case has no pricing', () => {
    render(<CaseDetailView application={recommended({ pricing: null })} idempotencyKey={KEY} />);

    click(screen.getByRole('button', { name: 'Approve' }));

    expect(screen.getByRole('dialog', { name: 'Approve ₱120,000.00 over 36 months, grade C?' })).toBeVisible();
  });

  it('shows neither panel when the case carries no actions', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.queryByRole('region', { name: 'Your recommendation' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your decision' })).not.toBeInTheDocument();
  });
});

const NO_ACTIONS = { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] } as const;

const APPROVAL: ApproverDecisionView = {
  id: '7e000000-0000-4000-8000-000000004001',
  recommendationId: COUNTER_OFFER.id,
  decision: 'approve',
  amount: '120000.00',
  tenorMonths: 36,
  grade: 'C',
  authority: { maxAmount: '1000000.00', grades: ['A', 'B', 'C'] },
  reasonCode: null,
  reasonText: null,
  note: null,
  approver: { displayName: 'Ben Castro', roleLabel: 'Approver' },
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
  reasonText: 'Affordability: the instalment is too high.',
  note: 'Income does not cover it.',
};

const RETURN: ApproverDecisionView = {
  ...DECLINE,
  id: '7e000000-0000-4000-8000-000000004003',
  decision: 'return',
  reasonCode: null,
  reasonText: null,
  note: 'Please check the payslip again.',
};

describe('CaseDetailView review section', () => {
  it('lists the recommendation read-only when the viewer has no action', () => {
    render(<CaseDetailView application={recommended({ actions: NO_ACTIONS, viewerAuthority: null })} idempotencyKey={KEY} />);

    const section = screen.getByRole('region', { name: 'Review' });
    expect(within(section).getByText('Counter-offer ₱120,000.00 over 36 months')).toBeVisible();
    expect(within(section).getByText(/Paolo Tan \(Loan officer\)/)).toBeVisible();
    expect(within(section).getByText('Differs from the automated recommendation (₱160,000.00 over 24 months)')).toBeVisible();
    expect(within(section).getByText('Note: Lower instalment fits his take-home pay.')).toBeVisible();
    expect(within(section).queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows an approval with its terms, grade and the authority applied', () => {
    const application = recommended({
      status: 'APPROVED',
      actions: NO_ACTIONS,
      viewerAuthority: null,
      approverDecisions: [APPROVAL],
    });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const section = screen.getByRole('region', { name: 'Review' });
    expect(within(section).getByText('Approved ₱120,000.00 over 36 months, grade C')).toBeVisible();
    expect(within(section).getByText(/Ben Castro \(Approver\)/)).toBeVisible();
    expect(within(section).getByText('Authority applied: up to ₱1,000,000.00 for grades A, B, C')).toBeVisible();
  });

  it('shows a decline and a return with their reason and note', () => {
    const application = recommended({
      status: 'DECLINED',
      actions: NO_ACTIONS,
      viewerAuthority: null,
      approverDecisions: [DECLINE, RETURN],
    });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const section = screen.getByRole('region', { name: 'Review' });
    expect(within(section).getByText('Declined')).toBeVisible();
    expect(within(section).getByText('Affordability: the instalment is too high.')).toBeVisible();
    expect(within(section).getByText('Note: Income does not cover it.')).toBeVisible();
    expect(within(section).getByText('Returned to the loan officer')).toBeVisible();
    expect(within(section).getByText('Note: Please check the payslip again.')).toBeVisible();
  });

  it('puts the newest entry first', () => {
    const application = recommended({ actions: NO_ACTIONS, viewerAuthority: null, approverDecisions: [APPROVAL] });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    const items = within(screen.getByRole('region', { name: 'Review' })).getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Approved ₱120,000.00 over 36 months, grade C');
    expect(items[1]).toHaveTextContent('Counter-offer ₱120,000.00 over 36 months');
  });

  it('is left out when the case has no recommendation or decision', () => {
    render(<CaseDetailView application={joelReferredCase({ actions: NO_ACTIONS })} idempotencyKey={KEY} />);

    expect(screen.queryByRole('region', { name: 'Review' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Earlier on this case' })).not.toBeInTheDocument();
  });

  it('does not repeat what the recommendation form already lists', () => {
    const application = referred({ recommendations: [COUNTER_OFFER], approverDecisions: [RETURN] });
    render(<CaseDetailView application={application} idempotencyKey={KEY} />);

    expect(screen.queryByRole('region', { name: 'Review' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Counter-offer ₱120,000.00 over 36 months')).toHaveLength(1);
  });

  it('does not repeat the latest recommendation the approver panel shows', () => {
    render(<CaseDetailView application={recommended()} idempotencyKey={KEY} />);

    expect(screen.queryByRole('region', { name: 'Review' })).not.toBeInTheDocument();
    expect(screen.getAllByText('Counter-offer ₱120,000.00 over 36 months')).toHaveLength(1);
  });

  it('lists the earlier decisions beside the approver panel', () => {
    render(<CaseDetailView application={recommended({ approverDecisions: [RETURN] })} idempotencyKey={KEY} />);

    const section = screen.getByRole('region', { name: 'Earlier on this case' });
    expect(within(section).getByText('Returned to the loan officer')).toBeVisible();
    expect(within(section).queryByText('Counter-offer ₱120,000.00 over 36 months')).not.toBeInTheDocument();
  });
});

describe('RecommendationPanel accessibility and labelling', () => {
  it('moves focus to the decision group when Send is pressed with nothing chosen', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    const group = screen.getByRole('group', { name: 'Your recommendation' });
    expect(group).toHaveFocus();
    expect(group).toHaveAccessibleDescription(REVIEW_MESSAGES.decisionRequired);
    expect(within(group).getByRole('alert')).toHaveTextContent(REVIEW_MESSAGES.decisionRequired);
  });

  it('labels the automated recommendation as coming from simulated services', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    expect(screen.getByText('Based on simulated services — see Service results on the Decision tab.')).toBeVisible();
    expect(screen.getByText('Simulated')).toBeVisible();
  });

  it('makes the whole radio row one label, with the radio named by its label alone', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);

    const radio = screen.getByRole('radio', { name: 'Counter-offer' });
    const row = radio.closest('label');
    expect(row).not.toBeNull();
    expect(row).toHaveClass('min-h-touch');
    expect(row).toHaveTextContent('Recommend other terms, starting from the automated ones.');
    expect(radio).toHaveClass('size-6');
    expect(radio).toHaveAccessibleDescription('Recommend other terms, starting from the automated ones.');
  });

  it('limits the note to 1000 characters and counts them', () => {
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    click(screen.getByRole('radio', { name: 'Decline' }));

    const note = screen.getByLabelText('Note (required)');
    expect(note).toHaveAttribute('maxlength', '1000');
    expect(screen.getByText('0/1000')).toBeVisible();
    type(note, 'Outside policy.');
    expect(screen.getByText('15/1000')).toBeVisible();
  });

  it('puts the focus on the refusal when the API refuses the send', async () => {
    recommend.mockResolvedValue({ fieldErrors: [], problem: { message: REVIEW_MESSAGES.caseChanged, reload: true } });
    render(<RecommendationPanel application={referred()} idempotencyKey={KEY} />);
    click(screen.getByRole('radio', { name: 'Approve' }));

    click(screen.getByRole('button', { name: 'Send recommendation' }));
    click(screen.getByRole('button', { name: 'Confirm recommendation' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveFocus();
  });
});

describe('ApproverPanel accessibility and labelling', () => {
  it('labels the decision summary as coming from simulated services', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(screen.getByText('Based on simulated services — see Service results on the Decision tab.')).toBeVisible();
  });

  it('says in the approval confirmation when the case has no monthly rate', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Approve' }));

    expect(within(screen.getByRole('dialog')).getByText('Monthly rate not available on this case.')).toBeVisible();
  });

  it('does not say the rate is missing when the case has one', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent="1.6000" />);

    click(screen.getByRole('button', { name: 'Approve' }));

    expect(screen.queryByText('Monthly rate not available on this case.')).not.toBeInTheDocument();
  });

  it('disables Approve, with the reason, when there is no recommendation with an amount', () => {
    const noAmount: RecommendationView = { ...COUNTER_OFFER, decision: 'decline', amount: null, tenorMonths: null };
    render(<ApproverPanel application={recommended({ recommendations: [noAmount] })} idempotencyKey={KEY} monthlyRatePercent={null} />);

    const approve = screen.getByRole('button', { name: 'Approve' });
    expect(approve).toBeDisabled();
    expect(approve).toHaveAccessibleDescription('Approve is unavailable. There is no recommendation with an amount to approve.');
    expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
  });

  it('says in the decline or return group that the reason and note are not kept with an approval', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    const group = screen.getByRole('group', { name: 'To decline or return' });
    expect(within(group).getByText('The reason and note are kept with a decline or a return, not with an approval.')).toBeVisible();
  });

  it('limits the note to 1000 characters and counts them', () => {
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    expect(screen.getByLabelText('Note (required to decline or return)')).toHaveAttribute('maxlength', '1000');
    expect(screen.getByText('0/1000')).toBeVisible();
  });

  it('puts the focus on the refusal when the API refuses the decision', async () => {
    decide.mockResolvedValue({ fieldErrors: [], problem: { message: REVIEW_MESSAGES.caseChanged, reload: true } });
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Approve' }));
    click(screen.getByRole('button', { name: 'Confirm approval' }));

    expect(await screen.findByRole('alert')).toHaveFocus();
  });

  it('keeps the focus inside the panel while a send is pending', async () => {
    decide.mockReturnValue(new Promise<ReviewActionState>(() => undefined));
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Approve' }));
    click(screen.getByRole('button', { name: 'Confirm approval' }));

    await waitFor(() => expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled());
    expect(screen.getByRole('heading', { name: 'Your decision' })).toHaveFocus();
  });

  it('names the pending decision on its own button and leaves the others as they are', async () => {
    decide.mockReturnValue(new Promise<ReviewActionState>(() => undefined));
    render(<ApproverPanel application={recommended()} idempotencyKey={KEY} monthlyRatePercent={null} />);

    click(screen.getByRole('button', { name: 'Approve' }));
    click(screen.getByRole('button', { name: 'Confirm approval' }));

    expect(await screen.findByRole('button', { name: 'Approving…' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decline' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Return to loan officer' })).toBeDisabled();
  });
});
