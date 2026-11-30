import type { ApplicationDetail, RecommendationView, ViewerAuthorityView } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  joelReferredCase,
  MARIA_OFFER,
  mariaApprovedCase,
  NO_CASE_ACTIONS,
} from '@/test-support/application-fixtures';
import { CAN_RECHECK_BOTH, mariaBureauOutageCase, mariaKycOutageCase } from '@/test-support/recheck-fixtures';

// case-page-layout "Every confirmation keeps its wording" (design D9, task 2.6): the dialogs whose text nothing
// pinned take the artboard 6.12 wording. Only the sentences the artboards give are asserted here; the wording the
// other suites pin (titles, terms, "Note: ...") is left to them.

const actions = vi.hoisted(() => ({
  recommendAction: vi.fn(),
  recheckAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
  submitBookingAction: vi.fn(),
  checkBookingAction: vi.fn(),
  retryBookingAction: vi.fn(),
  retryDisbursementAction: vi.fn(),
}));
vi.mock('./actions', () => actions);
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { CaseDetailView } from './case-detail-view';

const KEY = '88888888-8888-4888-8888-888888888888';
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

function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function enter(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

function show(application: ApplicationDetail): void {
  render(<CaseDetailView application={application} idempotencyKey={KEY} />);
}

function recommended(): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    recommendations: [COUNTER_OFFER],
    viewerAuthority: WITHIN,
    actions: { ...NO_CASE_ACTIONS, decide: true },
  });
}

afterEach(() => {
  cleanup();
  for (const action of Object.values(actions)) {
    action.mockReset();
  }
});

describe('Scenario: Every confirmation keeps its wording (artboard 6.12 text where nothing pinned today\'s)', () => {
  it('Approve this case: says the loan officer prepares the offer next', () => {
    show(recommended());

    click(screen.getByRole('button', { name: 'Approve' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('The loan officer prepares the offer next.')).toBeVisible();
    expect(dialog).not.toHaveTextContent('The case moves to Approved');
  });

  it('Decline this case: says the case closes and the reason and note are kept in the history', () => {
    show(recommended());
    enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required to decline or return)'), 'Outside policy.');

    click(screen.getByRole('button', { name: 'Decline' }));

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        'The case closes and the applicant is not offered a loan. Your reason and note are kept in the case history.',
      ),
    ).toBeVisible();
    expect(within(dialog).getByText('Note: Outside policy.')).toBeVisible();
  });

  it('Return this case to the loan officer: says the officer gets the case back with the note', () => {
    show(recommended());
    enter(screen.getByLabelText('Note (required to decline or return)'), 'Check the payslip.');

    click(screen.getByRole('button', { name: 'Return to loan officer' }));

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('The loan officer gets the case back with your note and can send a new recommendation.'),
    ).toBeVisible();
    expect(within(dialog).getByText('Note: Check the payslip.')).toBeVisible();
  });

  it('Send this recommendation: says it goes to an approver and cannot be changed after sending', () => {
    show(joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }));
    click(screen.getByRole('radio', { name: 'Decline' }));
    enter(screen.getByLabelText('Reason (required)'), 'RVW_POLICY');
    enter(screen.getByLabelText('Note (required)'), 'Outside policy.');

    click(screen.getByRole('button', { name: 'Send recommendation' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('It goes to an approver. You can’t change it after sending.')).toBeVisible();
    expect(dialog).not.toHaveTextContent('The case moves to Recommended');
  });

  it('Record acceptance and e-signature: says the e-signature is simulated', () => {
    show(mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } }));
    click(screen.getByRole('checkbox', { name: 'The borrower accepted this offer.' }));

    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('The e-signature is simulated; nothing real is signed.')).toBeVisible();
    expect(within(dialog).getByText(/Recording that Maria Santos accepted this offer\./)).toBeVisible();
    expect(dialog).not.toHaveTextContent('The case moves to Offer accepted');
  });

  it('Re-check credit bureau: the title drops "the" and the text says the status stays the same', () => {
    show(mariaBureauOutageCase());

    click(within(screen.getByRole('region', { name: 'Re-check after an outage' })).getByRole('button', { name: 'Re-check credit bureau' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Re-check credit bureau?' })).toBeVisible();
    expect(dialog).toHaveTextContent('The case status stays the same; the answer is added as a new record.');
    expect(dialog).toHaveTextContent('Maria Santos');
  });

  it('Re-check KYC/AML: the title keeps the service name and the text says the status stays the same', () => {
    show(mariaKycOutageCase({ actions: CAN_RECHECK_BOTH }));

    click(within(screen.getByRole('region', { name: 'Re-check after an outage' })).getByRole('button', { name: 'Re-check KYC/AML' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('heading', { name: 'Re-check KYC/AML?' })).toBeVisible();
    expect(dialog).toHaveTextContent('The case status stays the same; the answer is added as a new record.');
  });
});
