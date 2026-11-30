import type * as ApiClient from '@/lib/api-client';
import {
  type AcceptanceView,
  type ApplicationDetail,
  type CaseEventView,
  HTTP_STATUS,
  type OfferView,
  ProblemCode,
  REVIEW_MESSAGES,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  JOEL_CASE_ID,
  JOEL_OFFER,
  joelReferredCase,
  MARIA_ACCEPTANCE,
  MARIA_CASE_ID,
  MARIA_OFFER,
  mariaApprovedCase,
} from '@/test-support/application-fixtures';

// Scenarios of loan-offer (the case page prepares the offer and records the acceptance after a confirmation)
// and simulated-e-signature (the case page labels the signature), driven through the real case page and the
// real Server Actions. Only the API client and the Next.js runtime are faked.

const nav = vi.hoisted(() => {
  class RedirectSignal extends Error {
    constructor(readonly url: string) {
      super(`NEXT_REDIRECT ${url}`);
    }
  }
  return {
    RedirectSignal,
    redirect: vi.fn((url: string) => {
      throw new RedirectSignal(url);
    }),
    revalidatePath: vi.fn(),
  };
});
vi.mock('next/navigation', () => ({ redirect: nav.redirect }));
vi.mock('next/cache', () => ({ revalidatePath: nav.revalidatePath }));
vi.mock('next/headers', () => ({ cookies: () => Promise.resolve({ get: vi.fn(), set: vi.fn(), delete: vi.fn() }) }));
vi.mock('@/lib/api-client', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>();
  return { ...actual, getApplication: vi.fn(), prepareOffer: vi.fn(), acceptOffer: vi.fn() };
});

import { acceptOffer, ApiProblem, getApplication, prepareOffer } from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const prepareMock = vi.mocked(prepareOffer);
const acceptMock = vi.mocked(acceptOffer);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const NO_ACTIONS = { recommend: false, decide: false, prepareOffer: false, acceptOffer: false, submitBooking: false, checkBooking: false, retryBooking: false, retryDisbursement: false, recheck: [] };
const CAN_PREPARE = { ...NO_ACTIONS, prepareOffer: true };
const CAN_ACCEPT = { ...NO_ACTIONS, acceptOffer: true };

const PAOLO = { displayName: 'Paolo Tan', roleLabel: 'Loan officer' } as const;

const E_SIGNATURE_OUTAGE = 'E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.';
const CORE_OUTAGE = 'Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.';

/** Maria Santos, AUTO_APPROVED, no offer yet, as Paolo Tan sees it. */
function mariaNoOffer(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return mariaApprovedCase({ actions: CAN_PREPARE, ...overrides });
}

/** Maria Santos, AUTO_APPROVED, her offer prepared, as Paolo Tan sees it. */
function mariaOffered(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return mariaApprovedCase({ offer: MARIA_OFFER, actions: CAN_ACCEPT, ...overrides });
}

/** Joel Reyes, APPROVED for the counter-offer 120000.00 over 36 months, his offer prepared. He requested 200000.00 over 24. */
function joelOffered(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({ status: 'APPROVED', version: 6, offer: JOEL_OFFER, actions: CAN_ACCEPT, ...overrides });
}

/** Maria Santos asked for 300000.00 and was auto-approved for 280000.00; the core's quote is on her offer. */
const LOWER_OFFER: OfferView = {
  ...MARIA_OFFER,
  amount: '280000.00',
  interest: '80640.00',
  totalOfPayments: '360640.00',
  processingFee: '5600.00',
  netProceeds: '274400.00',
  regularInstalment: '15026.67',
  finalInstalment: '15026.59',
  differenceFromRequest: {
    requestedAmount: '300000.00',
    requestedTenorMonths: 24,
    amountDiffers: true,
    tenorDiffers: false,
    text: 'Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income.',
  },
};

function mariaLowerOffer(): ApplicationDetail {
  const base = mariaApprovedCase();
  return mariaOffered({
    amount: '300000.00',
    declaredMonthlyIncome: '72000.00',
    verifiedMonthlyIncome: '72000.00',
    decision: { ...base.decision, recommendedTerms: { amount: '280000.00', tenorMonths: 24, note: null } },
    offer: LOWER_OFFER,
  });
}

const ACCEPTED_ENTRY: CaseEventView = {
  sequence: 4,
  occurredAt: '2026-11-28T04:00:00.000Z',
  actor: { kind: 'staff', ...PAOLO },
  fromStatus: 'AUTO_APPROVED',
  toStatus: 'OFFER_ACCEPTED',
  reason: `Borrower accepted the offer; signed with Simulated e-signature, reference ${MARIA_ACCEPTANCE.signatureReference}.`,
  changes: { before: {}, after: {} },
};

/** Maria Santos's case once her acceptance is recorded, read-only for Paolo Tan. */
function mariaAccepted(acceptance: AcceptanceView = MARIA_ACCEPTANCE): ApplicationDetail {
  const base = mariaApprovedCase();
  return mariaApprovedCase({
    status: 'OFFER_ACCEPTED',
    version: 4,
    offer: MARIA_OFFER,
    acceptance,
    actions: NO_ACTIONS,
    history: [ACCEPTED_ENTRY, ...base.history],
  });
}

async function renderCase(application: ApplicationDetail, tab?: string) {
  getMock.mockResolvedValue(application);
  const query = tab === undefined ? {} : { tab };
  return render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve(query) }));
}

/** The user-event package is not a dependency of this app, so the tests drive the DOM with fireEvent. */
function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function offerPanel(): HTMLElement {
  return screen.getByRole('region', { name: 'Offer' });
}

function tickBorrowerAccepted(): void {
  click(screen.getByRole('checkbox', { name: 'The borrower accepted this offer.' }));
}

function openAcceptanceConfirmation(): HTMLElement {
  tickBorrowerAccepted();
  click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));
  return screen.getByRole('dialog', { name: 'Record acceptance and e-signature?' });
}

function allClasses(container: HTMLElement): string[] {
  return [...container.querySelectorAll('*')].map((element) => element.getAttribute('class') ?? '');
}

beforeEach(() => {
  getMock.mockReset();
  prepareMock.mockReset();
  acceptMock.mockReset();
  nav.redirect.mockClear();
  nav.revalidatePath.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('loan-offer: the case page shows the offer and records acceptance after a confirmation', () => {
  describe('Scenario: Offer panel before and after preparing', () => {
    it('shows "Prepare offer" and no figures on an auto-approved case with no offer', async () => {
      await renderCase(mariaNoOffer());

      const panel = offerPanel();
      expect(within(panel).getByRole('button', { name: 'Prepare offer' })).toBeEnabled();
      expect(within(panel).queryByText('Quoted by core banking')).not.toBeInTheDocument();
      expect(within(panel).queryByRole('button', { name: 'Record acceptance and e-signature' })).not.toBeInTheDocument();
    });

    it('asks the API to prepare the offer for the case when Paolo presses "Prepare offer"', async () => {
      prepareMock.mockResolvedValue({ offer: MARIA_OFFER, existing: false });
      await renderCase(mariaNoOffer());

      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));

      await waitFor(() => expect(prepareMock).toHaveBeenCalledTimes(1));
      expect(prepareMock).toHaveBeenCalledWith(MARIA_CASE_ID);
    });

    it('asks the page to refresh the case after the offer is prepared', async () => {
      prepareMock.mockResolvedValue({ offer: MARIA_OFFER, existing: false });
      await renderCase(mariaNoOffer());

      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${MARIA_CASE_ID}`));
    });

    it('shows the offer figures to the centavo once the case comes back with the offer', async () => {
      await renderCase(mariaOffered());

      const panel = offerPanel();
      expect(within(panel).getByText('₱150,000.00')).toBeVisible();
      expect(within(panel).getByText('24 months')).toBeVisible();
      expect(within(panel).getByText('1.2000% a month')).toBeVisible();
      expect(within(panel).getByText('24 × ₱8,050.00')).toBeVisible();
      expect(within(panel).getByText('₱43,200.00')).toBeVisible();
      expect(within(panel).getByText('₱193,200.00')).toBeVisible();
      expect(within(panel).getByText('₱3,000.00')).toBeVisible();
    });

    it('shows "Quoted by core banking" with a "Simulated" label on the offer', async () => {
      await renderCase(mariaOffered());

      const panel = offerPanel();
      expect(within(panel).getByText('Quoted by core banking')).toBeVisible();
      expect(within(panel).getByText('Simulated')).toBeVisible();
    });

    it('offers "Record acceptance and e-signature" once the offer is prepared', async () => {
      await renderCase(mariaOffered());

      expect(within(offerPanel()).getByRole('button', { name: 'Record acceptance and e-signature' })).toBeEnabled();
    });

    it('no longer offers "Prepare offer" once the offer is prepared', async () => {
      await renderCase(mariaOffered());

      expect(screen.queryByRole('button', { name: 'Prepare offer' })).not.toBeInTheDocument();
    });

    it('shows the last instalment apart when it differs from the others', async () => {
      await renderCase(joelOffered());

      expect(within(offerPanel()).getByText('35 × ₱5,253.33, then ₱5,253.45')).toBeVisible();
    });

    it('offers neither action to a viewer the API gives no offer actions', async () => {
      await renderCase(mariaApprovedCase({ actions: NO_ACTIONS }));

      expect(screen.queryByRole('button', { name: 'Prepare offer' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Record acceptance and e-signature' })).not.toBeInTheDocument();
      expect(within(offerPanel()).getByText(/No offer has been prepared yet/)).toBeVisible();
    });

    it('shows no offer section on a referred case', async () => {
      await renderCase(joelReferredCase());

      expect(screen.queryByRole('region', { name: 'Offer' })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Core banking in outage, shown on the page', () => {
    it('shows the API detail and says the case has no offer when preparing is refused with 503', async () => {
      prepareMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, CORE_OUTAGE),
      );
      await renderCase(mariaNoOffer());

      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(CORE_OUTAGE);
      expect(within(offerPanel()).queryByText('Quoted by core banking')).not.toBeInTheDocument();
    });

    it('does not refresh the case after a refused prepare', async () => {
      prepareMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, CORE_OUTAGE),
      );
      await renderCase(mariaNoOffer());

      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));
      await screen.findByRole('alert');

      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('lets Paolo try again after the outage', async () => {
      prepareMock.mockRejectedValueOnce(
        new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, CORE_OUTAGE),
      );
      prepareMock.mockResolvedValueOnce({ offer: MARIA_OFFER, existing: false });
      await renderCase(mariaNoOffer());
      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));
      await screen.findByRole('alert');

      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));

      await waitFor(() => expect(prepareMock).toHaveBeenCalledTimes(2));
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${MARIA_CASE_ID}`));
    });

    it('says what to do when the API says the offer is not available', async () => {
      prepareMock.mockRejectedValue(
        new ApiProblem(
          HTTP_STATUS.Conflict,
          ProblemCode.OfferNotAvailable,
          'An offer can be prepared only for an approved or auto-approved case.',
        ),
      );
      await renderCase(mariaNoOffer());

      click(within(offerPanel()).getByRole('button', { name: 'Prepare offer' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent('An offer can be prepared only for an approved or auto-approved case.');
      expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
    });
  });

  describe('Scenario: Acceptance confirmation', () => {
    it('shows the offer terms, instalments, total, fee and "Simulated e-signature." in the confirmation', async () => {
      await renderCase(joelOffered());

      const dialog = openAcceptanceConfirmation();

      expect(
        within(dialog).getByText(
          '₱120,000.00 over 36 months: 35 × ₱5,253.33, then ₱5,253.45. Total of payments ₱189,120.00. Processing fee ₱2,400.00. Simulated e-signature.',
        ),
      ).toBeVisible();
    });

    it('shows "Differs from the request (₱200,000.00 over 24 months)." in the confirmation', async () => {
      await renderCase(joelOffered());

      const dialog = openAcceptanceConfirmation();

      expect(within(dialog).getByText('Differs from the request (₱200,000.00 over 24 months).')).toBeVisible();
    });

    it('states in the confirmation that the borrower accepted the offer', async () => {
      await renderCase(joelOffered());

      const dialog = openAcceptanceConfirmation();

      expect(within(dialog).getByText('Recording that Joel Reyes accepted this offer.')).toBeVisible();
    });

    it('sends nothing until Paolo confirms', async () => {
      await renderCase(joelOffered());

      openAcceptanceConfirmation();

      expect(acceptMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('opens no confirmation when the borrower-accepted statement is not ticked, and says so next to it', async () => {
      await renderCase(joelOffered());

      click(screen.getByRole('button', { name: 'Record acceptance and e-signature' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('checkbox', { name: 'The borrower accepted this offer.' })).toHaveAccessibleDescription(
        REVIEW_MESSAGES.borrowerAcceptedRequired,
      );
      expect(acceptMock).not.toHaveBeenCalled();
    });

    it('sends nothing when Paolo presses "Cancel" in the confirmation, and closes it', async () => {
      await renderCase(joelOffered());
      const dialog = openAcceptanceConfirmation();

      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(acceptMock).not.toHaveBeenCalled();
    });

    it('sends nothing when Paolo dismisses the confirmation with Esc', async () => {
      await renderCase(joelOffered());
      const dialog = openAcceptanceConfirmation();

      fireEvent(dialog, new Event('cancel', { cancelable: true }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(acceptMock).not.toHaveBeenCalled();
    });

    it('sends the acceptance with the case version, borrowerAccepted true and a UUID key once Paolo confirms', async () => {
      acceptMock.mockResolvedValue(mariaAccepted());
      await renderCase(joelOffered());
      openAcceptanceConfirmation();

      click(screen.getByRole('button', { name: 'Confirm acceptance' }));

      await waitFor(() => expect(acceptMock).toHaveBeenCalledTimes(1));
      expect(acceptMock).toHaveBeenCalledWith(JOEL_CASE_ID, { version: 6, borrowerAccepted: true }, expect.stringMatching(UUID));
    });

    it('asks the page to refresh the case after the API records the acceptance', async () => {
      acceptMock.mockResolvedValue(mariaAccepted());
      await renderCase(joelOffered());
      openAcceptanceConfirmation();

      click(screen.getByRole('button', { name: 'Confirm acceptance' }));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${JOEL_CASE_ID}`));
    });

    it('leaves out the difference line when the offer is what was requested', async () => {
      await renderCase(mariaOffered());

      const dialog = openAcceptanceConfirmation();

      expect(within(dialog).queryByText(/Differs from the request/)).not.toBeInTheDocument();
      expect(
        within(dialog).getByText(
          '₱150,000.00 over 24 months: 24 × ₱8,050.00. Total of payments ₱193,200.00. Processing fee ₱3,000.00. Simulated e-signature.',
        ),
      ).toBeVisible();
    });
  });

  describe('Scenario: Service unavailable shown on the page', () => {
    async function confirmAcceptanceInOutage() {
      acceptMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, E_SIGNATURE_OUTAGE),
      );
      await renderCase(mariaOffered());
      openAcceptanceConfirmation();
      click(screen.getByRole('button', { name: 'Confirm acceptance' }));
      return screen.findByRole('alert');
    }

    it('shows "E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly."', async () => {
      const alert = await confirmAcceptanceInOutage();

      expect(alert).toHaveTextContent(E_SIGNATURE_OUTAGE);
    });

    it('still reads "Auto-approved" and not "Offer accepted"', async () => {
      await confirmAcceptanceInOutage();

      expect(screen.getAllByText('Auto-approved').length).toBeGreaterThanOrEqual(1);
      expect(screen.queryByText('Offer accepted')).not.toBeInTheDocument();
    });

    it('does not refresh the case or show an acceptance after the refusal', async () => {
      await confirmAcceptanceInOutage();

      expect(nav.revalidatePath).not.toHaveBeenCalled();
      expect(screen.queryByText(/Accepted by/)).not.toBeInTheDocument();
    });

    it('keeps "Record acceptance and e-signature" available so Paolo can try again', async () => {
      await confirmAcceptanceInOutage();

      expect(screen.getByRole('button', { name: 'Record acceptance and e-signature' })).toBeEnabled();
    });

    it('does not add the refusal as the plain "case changed" message and offers no reload for an outage', async () => {
      const alert = await confirmAcceptanceInOutage();

      expect(alert).not.toHaveTextContent(REVIEW_MESSAGES.caseChanged);
      expect(within(alert).queryByRole('link', { name: 'Reload' })).not.toBeInTheDocument();
    });

    it('shows the timeout cause when the API names "timeout"', async () => {
      const timeout = 'E-signature (simulated) is unavailable (timeout). Nothing was recorded. Try again shortly.';
      acceptMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, timeout));
      await renderCase(mariaOffered());
      openAcceptanceConfirmation();

      click(screen.getByRole('button', { name: 'Confirm acceptance' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(timeout);
    });

    it('asks Paolo to reload when the case changed under him', async () => {
      acceptMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'The case is at version 5, not 3.'),
      );
      await renderCase(mariaOffered());
      openAcceptanceConfirmation();

      click(screen.getByRole('button', { name: 'Confirm acceptance' }));

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(REVIEW_MESSAGES.caseChanged);
      expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
    });
  });

  describe('Scenario: Quote date shown with the offer', () => {
    it('shows "Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked."', async () => {
      await renderCase(mariaOffered());

      expect(
        within(offerPanel()).getByText('Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked.'),
      ).toBeVisible();
    });

    it('shows the same quote date and amounts when Paolo opens the case on a later day', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-15T02:00:00.000Z'));

      await renderCase(mariaOffered());

      const panel = offerPanel();
      expect(within(panel).getByText('Quoted on 28 Nov 2026. Due dates are fixed when the loan is booked.')).toBeVisible();
      expect(within(panel).getByText('₱193,200.00')).toBeVisible();
      expect(within(panel).getByText('24 × ₱8,050.00')).toBeVisible();
    });
  });

  describe('Scenario: The figures are the core\'s (page part)', () => {
    it('shows the quote reference starting "SIM-QT-"', async () => {
      await renderCase(mariaOffered());

      const reference = within(offerPanel()).getByText(MARIA_OFFER.quoteReference);
      expect(reference).toBeVisible();
      expect(reference.textContent).toMatch(/^SIM-QT-/);
    });

    it('shows the name "Simulated core banking" as the quoting service', async () => {
      await renderCase(mariaOffered());

      expect(within(offerPanel()).getByText('Simulated core banking')).toBeVisible();
    });

    it('labels the offer "Simulated"', async () => {
      await renderCase(mariaOffered());

      expect(within(offerPanel()).getByText('Simulated')).toBeVisible();
    });

    it('shows the date the offer was quoted for', async () => {
      await renderCase(joelOffered());

      expect(within(offerPanel()).getByText(/Quoted on 28 Nov 2026\./)).toBeVisible();
    });

    it('shows the instalments and totals as the core quoted them for the counter-offer', async () => {
      await renderCase(joelOffered());

      const panel = offerPanel();
      expect(within(panel).getByText('₱120,000.00')).toBeVisible();
      expect(within(panel).getByText('1.6000% a month')).toBeVisible();
      expect(within(panel).getByText('₱69,120.00')).toBeVisible();
      expect(within(panel).getByText('₱189,120.00')).toBeVisible();
      expect(within(panel).getByText('₱2,400.00')).toBeVisible();
    });
  });

  describe('Scenario: Auto-approved for less than requested (page message)', () => {
    it('shows "Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income."', async () => {
      await renderCase(mariaLowerOffer());

      expect(
        within(offerPanel()).getByText(
          'Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income.',
        ),
      ).toBeVisible();
    });

    it('shows the offer figures for 280000.00 with 23 instalments and a lower last one', async () => {
      await renderCase(mariaLowerOffer());

      const panel = offerPanel();
      expect(within(panel).getByText('23 × ₱15,026.67, then ₱15,026.59')).toBeVisible();
      expect(within(panel).getByText('₱360,640.00')).toBeVisible();
      expect(within(panel).getByText('₱80,640.00')).toBeVisible();
      expect(within(panel).getByText('₱5,600.00')).toBeVisible();
    });

    it('shows "Differs from the request (₱300,000.00 over 24 months)." in the acceptance confirmation', async () => {
      await renderCase(mariaLowerOffer());

      const dialog = openAcceptanceConfirmation();

      expect(within(dialog).getByText('Differs from the request (₱300,000.00 over 24 months).')).toBeVisible();
    });
  });

  describe('Scenario: Approved counter-offer differs from the request', () => {
    it('says "Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer."', async () => {
      await renderCase(joelOffered());

      expect(
        within(offerPanel()).getByText(
          'Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.',
        ),
      ).toBeVisible();
    });

    it('shows the difference next to the offer figures, inside the offer panel only', async () => {
      await renderCase(joelOffered());

      expect(screen.getAllByText(/Offer differs from the request/)).toHaveLength(1);
      expect(within(offerPanel()).getByText(/Offer differs from the request/)).toBeVisible();
    });
  });

  describe('Scenario: Offer equal to the request', () => {
    it('shows no difference message on Maria Santos\'s offer', async () => {
      await renderCase(mariaOffered());

      expect(screen.queryByText(/differs from the request/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/lower than the .* requested/)).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Offer panel at phone width', () => {
    // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the
    // structure that keeps a 360 px screen from scrolling sideways.
    it('has every offer figure and the acceptance action in the markup', async () => {
      await renderCase(joelOffered());

      const panel = offerPanel();
      for (const label of [
        'Amount',
        'Tenor',
        'Monthly rate',
        'Instalments',
        'Interest',
        'Total of payments',
        'Processing fee',
        'Quote reference',
        'Quoted by',
      ]) {
        expect(within(panel).getByText(label, { selector: 'dt' })).toBeVisible();
      }
      expect(within(panel).getByRole('checkbox', { name: 'The borrower accepted this offer.' })).toBeVisible();
      expect(within(panel).getByRole('button', { name: 'Record acceptance and e-signature' })).toBeVisible();
    });

    it('stacks the offer figures in one column and puts two side by side only from 640 px up', async () => {
      await renderCase(mariaOffered());

      const grid = within(offerPanel()).getByText('Amount', { selector: 'dt' }).closest('dl');
      expect(grid?.className).toContain('grid-cols-1');
      expect(grid?.className).toContain('sm:grid-cols-2');
      expect(grid?.className).not.toMatch(/(^|\s)grid-cols-2/);
    });

    it('makes "Record acceptance and e-signature" full width on a phone', async () => {
      await renderCase(mariaOffered());

      expect(screen.getByRole('button', { name: 'Record acceptance and e-signature' })).toHaveClass('w-full');
    });

    it('makes "Prepare offer" full width on a phone', async () => {
      await renderCase(mariaNoOffer());

      expect(screen.getByRole('button', { name: 'Prepare offer' })).toHaveClass('w-full');
    });

    it('uses no fixed pixel widths and no horizontal scroll container in the offer panel', async () => {
      const { container } = await renderCase(joelOffered());

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets a long figure value wrap instead of overflowing', async () => {
      const LONG = 'SIM-QT-'.concat('0123456789abcdef'.repeat(8));
      await renderCase(mariaOffered({ offer: { ...MARIA_OFFER, quoteReference: LONG } }));

      expect(within(offerPanel()).getByText(LONG).className).toMatch(/break-(words|all)/);
    });

    it('lets the difference message wrap instead of overflowing', async () => {
      await renderCase(joelOffered());

      const message = within(offerPanel()).getByText(/Offer differs from the request/);
      expect(message.className).toMatch(/break-(words|all)/);
    });

    it('lets the confirmation dialog shrink to the screen and stack its buttons on a phone', async () => {
      await renderCase(joelOffered());

      const dialog = openAcceptanceConfirmation();

      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });
  });
});

describe('simulated-e-signature: every e-signature is labelled as simulated on the case page', () => {
  describe('Scenario: Labels on an accepted case', () => {
    it('shows "Accepted by Maria Santos, recorded by Paolo Tan"', async () => {
      await renderCase(mariaAccepted());

      expect(within(offerPanel()).getByText('Accepted by Maria Santos, recorded by Paolo Tan')).toBeVisible();
    });

    it('shows the signature reference starting "SIM-ES-"', async () => {
      await renderCase(mariaAccepted());

      const reference = within(offerPanel()).getByText(MARIA_ACCEPTANCE.signatureReference);
      expect(reference).toBeVisible();
      expect(reference.textContent).toMatch(/^SIM-ES-[0-9A-F]{12}$/);
    });

    it('labels the signature "Simulated" with the name "Simulated e-signature"', async () => {
      await renderCase(mariaAccepted());

      const acceptance = within(offerPanel()).getByRole('heading', { name: 'Acceptance' }).parentElement as HTMLElement;
      expect(within(acceptance).getByText('Simulated')).toBeVisible();
      expect(within(acceptance).getByText('Simulated e-signature')).toBeVisible();
    });

    it('shows when the acceptance was signed and by whom it was recorded', async () => {
      await renderCase(mariaAccepted());

      const acceptance = within(offerPanel()).getByRole('heading', { name: 'Acceptance' }).parentElement as HTMLElement;
      expect(within(acceptance).getByText(/Paolo Tan \(Loan officer\)/)).toBeVisible();
      expect(acceptance.querySelector('time')).toHaveAttribute('datetime', MARIA_ACCEPTANCE.signedAt);
    });

    it('shows the case as "Offer accepted"', async () => {
      await renderCase(mariaAccepted());

      expect(screen.getAllByText('Offer accepted').length).toBeGreaterThanOrEqual(1);
    });

    it('shows the history entry for the acceptance, naming the simulated e-signature', async () => {
      await renderCase(mariaAccepted(), 'history');

      const history = screen.getByRole('region', { name: 'History' });
      const newest = within(history).getAllByRole('listitem')[0];
      expect(newest).toHaveTextContent(/Auto-approved\s*→\s*to\s*Offer accepted/);
      expect(newest).toHaveTextContent('Paolo Tan');
      expect(newest).toHaveTextContent(/Simulated e-signature, reference SIM-ES-0123456789AB/);
    });

    it('shows the offer together with the acceptance, read-only', async () => {
      await renderCase(mariaAccepted());

      const panel = offerPanel();
      expect(within(panel).getByText('Quoted by core banking')).toBeVisible();
      expect(within(panel).queryByRole('button', { name: 'Record acceptance and e-signature' })).not.toBeInTheDocument();
      expect(within(panel).queryByRole('button', { name: 'Prepare offer' })).not.toBeInTheDocument();
    });

    it('shows no acceptance section before the borrower has accepted', async () => {
      await renderCase(mariaOffered());

      expect(within(offerPanel()).queryByRole('heading', { name: 'Acceptance' })).not.toBeInTheDocument();
      expect(screen.queryByText(/SIM-ES-/)).not.toBeInTheDocument();
    });
  });
});
