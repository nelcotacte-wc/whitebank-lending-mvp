import { type ApplicationDetail, REVIEW_MESSAGES } from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOEL_OFFER,
  joelReferredCase,
  MARIA_ACCEPTANCE,
  MARIA_OFFER,
  mariaApprovedCase,
} from '@/test-support/application-fixtures';

vi.mock('./actions', () => ({
  recommendAction: vi.fn(),
  approverDecisionAction: vi.fn(),
  prepareOfferAction: vi.fn(),
  acceptOfferAction: vi.fn(),
}));
vi.mock('next/navigation', () => ({ redirect: vi.fn() }));

import { acceptOfferAction, prepareOfferAction } from './actions';
import { CaseDetailView } from './case-detail-view';
import { OfferPanel } from './offer-panel';
import { showsOfferPanel } from './offer-text';
import { INITIAL_REVIEW_STATE } from './review-state';

const prepare = vi.mocked(prepareOfferAction);
const accept = vi.mocked(acceptOfferAction);

const KEY = '33333333-3333-4333-8333-333333333333';

const CAN_PREPARE = { recommend: false, decide: false, prepareOffer: true, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] };
const CAN_ACCEPT = { recommend: false, decide: false, prepareOffer: false, acceptOffer: true, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] };
const READ_ONLY = { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] };

function mariaNoOffer(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return mariaApprovedCase({ actions: CAN_PREPARE, ...overrides });
}

function mariaOffered(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return mariaApprovedCase({ offer: MARIA_OFFER, actions: CAN_ACCEPT, ...overrides });
}

/** Joel Reyes's APPROVED case with the approved counter-offer prepared; he asked for 200000.00 over 24 months. */
function joelOffered(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({ status: 'APPROVED', version: 6, offer: JOEL_OFFER, actions: CAN_ACCEPT, ...overrides });
}

/** The user-event package is not a dependency of this app, so the tests drive the DOM with fireEvent. */
function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function sentFields(call: unknown[] | undefined): Record<string, string> {
  const data = call?.[1];
  expect(data).toBeInstanceOf(FormData);
  return Object.fromEntries([...(data as FormData).entries()].map(([name, value]) => [name, typeof value === 'string' ? value : value.name]));
}

beforeEach(() => {
  prepare.mockReset();
  accept.mockReset();
  prepare.mockResolvedValue(INITIAL_REVIEW_STATE);
  accept.mockResolvedValue(INITIAL_REVIEW_STATE);
});
afterEach(cleanup);

describe('showsOfferPanel', () => {
  it.each([
    ['an auto-approved case', mariaNoOffer(), true],
    ['an approved case', joelOffered(), true],
    ['an accepted case with its offer', mariaApprovedCase({ status: 'OFFER_ACCEPTED', offer: MARIA_OFFER, actions: READ_ONLY }), true],
    ['a referred case', joelReferredCase(), false],
  ])('is %s: %s', (_name, application, expected) => {
    expect(showsOfferPanel(application)).toBe(expected);
  });
});

describe('OfferPanel without an offer', () => {
  it('offers Prepare offer to the loan officer and sends the case id', async () => {
    render(<OfferPanel application={mariaNoOffer()} idempotencyKey={KEY} />);

    click(screen.getByRole('button', { name: 'Prepare offer' }));

    await waitFor(() => expect(prepare).toHaveBeenCalledTimes(1));
    expect(sentFields(prepare.mock.calls[0])).toEqual({ applicationId: mariaNoOffer().id });
  });

  it('says no offer is prepared, with no action, to a viewer who cannot prepare it', () => {
    render(<OfferPanel application={mariaNoOffer({ actions: READ_ONLY })} idempotencyKey={KEY} />);

    expect(screen.getByText(/No offer has been prepared yet/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Prepare offer' })).not.toBeInTheDocument();
  });

  it('shows the API detail of a core banking outage with the request id, and the case status stays', async () => {
    const detail = 'Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.';
    prepare.mockResolvedValue({ fieldErrors: [], problem: { message: detail, reload: false, requestId: 'req-9' } });
    render(<OfferPanel application={mariaNoOffer()} idempotencyKey={KEY} />);

    click(screen.getByRole('button', { name: 'Prepare offer' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(detail);
    expect(alert).toHaveTextContent('Request id: req-9');
    expect(screen.getByRole('button', { name: 'Prepare offer' })).toBeEnabled();
  });
});

describe('OfferPanel with an offer', () => {
  it('shows the figures, the Simulated label, who quoted it, the reference and the quote date', () => {
    render(<OfferPanel application={mariaOffered()} idempotencyKey={KEY} />);

    expect(screen.getByText('Simulated')).toBeVisible();
    expect(screen.getByText('Quoted by core banking')).toBeVisible();
    expect(screen.getByText('24 × ₱8,050.00')).toBeVisible();
    expect(screen.getByText('₱193,200.00')).toBeVisible();
    expect(screen.getByText('₱3,000.00')).toBeVisible();
    expect(screen.getByText('SIM-QT-0123456789abcdef')).toBeVisible();
    expect(screen.getByText('Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Prepare offer' })).not.toBeInTheDocument();
  });

  it('shows no difference message when the offer is what was requested', () => {
    render(<OfferPanel application={mariaOffered()} idempotencyKey={KEY} />);

    expect(screen.queryByText(/differs from the request/i)).not.toBeInTheDocument();
  });

  it('shows the difference message the API sent for a counter-offer', () => {
    render(<OfferPanel application={joelOffered()} idempotencyKey={KEY} />);

    expect(screen.getByText('Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.')).toBeVisible();
    expect(screen.getByText('35 × ₱5,253.33, then ₱5,253.45')).toBeVisible();
  });

  it('shows the figures but no acceptance action to a viewer who cannot record it', () => {
    render(<OfferPanel application={mariaOffered({ actions: READ_ONLY })} idempotencyKey={KEY} />);

    expect(screen.getByText('₱193,200.00')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Record acceptance and e-signature' })).not.toBeInTheDocument();
  });
});

describe('OfferPanel acceptance', () => {
  it('asks for the borrower statement first, and opens no confirmation without it', () => {
    render(<OfferPanel application={joelOffered()} idempotencyKey={KEY} />);

    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));

    expect(screen.getByText(REVIEW_MESSAGES.borrowerAcceptedRequired)).toBeVisible();
    expect(screen.getByLabelText('The borrower accepted this offer.')).toHaveFocus();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(accept).not.toHaveBeenCalled();
  });

  it('confirms with the offer figures and the difference line, and sends nothing until confirmed', () => {
    render(<OfferPanel application={joelOffered()} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));

    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText(
        '₱120,000.00 over 36 months: 35 × ₱5,253.33, then ₱5,253.45. Total of payments ₱189,120.00. Processing fee ₱2,400.00. Simulated e-signature.',
      ),
    ).toBeVisible();
    expect(within(dialog).getByText('Differs from the request (₱200,000.00 over 24 months).')).toBeVisible();
    expect(within(dialog).getByText(/Joel Reyes accepted this offer/)).toBeVisible();
    expect(accept).not.toHaveBeenCalled();
  });

  it('leaves out the difference line when the offer is what was requested', () => {
    render(<OfferPanel application={mariaOffered()} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/^₱150,000.00 over 24 months: 24 × ₱8,050.00\./)).toBeVisible();
    expect(within(dialog).queryByText(/Differs from the request/)).not.toBeInTheDocument();
  });

  it('sends the case, its version, the page key and the statement once confirmed', async () => {
    const application = joelOffered();
    render(<OfferPanel application={application} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm acceptance' }));

    await waitFor(() => expect(accept).toHaveBeenCalledTimes(1));
    expect(sentFields(accept.mock.calls[0])).toEqual({
      idempotencyKey: KEY,
      applicationId: application.id,
      version: '6',
      borrowerAccepted: 'true',
    });
  });

  it('makes the whole checkbox row one label large enough to tap', () => {
    render(<OfferPanel application={joelOffered()} idempotencyKey={KEY} />);

    const checkbox = screen.getByRole('checkbox', { name: 'The borrower accepted this offer.' });
    const row = checkbox.closest('label');
    expect(row).not.toBeNull();
    expect(row).toHaveClass('min-h-touch');
    expect(checkbox).toHaveClass('size-6');

    click(screen.getByText('The borrower accepted this offer.'));
    expect(checkbox).toBeChecked();
  });

  it('sends nothing when the confirmation is cancelled', () => {
    render(<OfferPanel application={joelOffered()} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(accept).not.toHaveBeenCalled();
  });

  it('shows the API detail of an e-signature outage and the case still reads its status', async () => {
    const detail = 'E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.';
    accept.mockResolvedValue({ fieldErrors: [], problem: { message: detail, reload: false } });
    render(<CaseDetailView application={mariaOffered()} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm acceptance' }));

    expect(await screen.findByText(detail)).toBeVisible();
    expect(screen.getAllByText('Auto-approved').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Record acceptance and e-signature' })).toBeEnabled();
  });

  it('shows a statement error from the API next to the checkbox', async () => {
    accept.mockResolvedValue({
      fieldErrors: [{ field: 'borrowerAccepted', message: REVIEW_MESSAGES.borrowerAcceptedRequired }],
      problem: null,
    });
    render(<OfferPanel application={mariaOffered()} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm acceptance' }));

    expect(await screen.findByText(REVIEW_MESSAGES.borrowerAcceptedRequired)).toBeVisible();
  });
});

describe('OfferPanel after acceptance', () => {
  function accepted(): ApplicationDetail {
    return mariaApprovedCase({ status: 'OFFER_ACCEPTED', offer: MARIA_OFFER, acceptance: MARIA_ACCEPTANCE, actions: READ_ONLY });
  }

  it('shows the offer and who accepted and recorded it, with the Simulated e-signature label and reference', () => {
    render(<OfferPanel application={accepted()} idempotencyKey={KEY} />);

    expect(screen.getByText('Accepted by Maria Santos, recorded by Paolo Tan')).toBeVisible();
    expect(screen.getByText('Simulated e-signature')).toBeVisible();
    expect(screen.getByText('SIM-ES-0123456789AB')).toBeVisible();
    expect(screen.getByText('₱193,200.00')).toBeVisible();
    expect(screen.getAllByText('Simulated')).toHaveLength(2);
  });

  it('offers neither Prepare offer nor Record acceptance', () => {
    render(<OfferPanel application={accepted()} idempotencyKey={KEY} />);

    expect(screen.queryByRole('button', { name: 'Prepare offer' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Record acceptance and e-signature' })).not.toBeInTheDocument();
  });
});

describe('CaseDetailView offer section', () => {
  it('has no offer section for a case that is not approved', () => {
    render(<CaseDetailView application={joelReferredCase()} idempotencyKey={KEY} />);

    expect(screen.queryByRole('heading', { name: 'Offer' })).not.toBeInTheDocument();
  });

  it('shows the offer section for an auto-approved case', () => {
    render(<CaseDetailView application={mariaNoOffer()} idempotencyKey={KEY} />);

    expect(screen.getByRole('heading', { name: 'Offer' })).toBeVisible();
  });
});

// Last in the file: it never settles, and an unsettled action holds back the ones that follow it.
describe('OfferPanel while the acceptance is pending', () => {
  it('says Recording acceptance… on the button', async () => {
    accept.mockReturnValue(new Promise(() => undefined));
    render(<OfferPanel application={joelOffered()} idempotencyKey={KEY} />);

    click(screen.getByLabelText('The borrower accepted this offer.'));
    click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
    click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Confirm acceptance' }));

    expect(await screen.findByRole('button', { name: 'Recording acceptance…' })).toBeDisabled();
  });
});
