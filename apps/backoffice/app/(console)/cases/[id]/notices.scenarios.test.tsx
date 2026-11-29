import type * as ApiClient from '@/lib/api-client';
import {
  type ApplicationDetail,
  type ApproverDecisionView,
  type BookingActionResult,
  BOOKING_MESSAGES,
  HTTP_STATUS,
  ProblemCode,
  type RecommendationView,
  type ViewerAuthorityView,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bookingAttempt,
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  CAN_SUBMIT_BOOKING,
  joelReferredCase,
  MARIA_ACCOUNT_NUMBER,
  MARIA_CASE_ID,
  MARIA_DESTINATION,
  MARIA_OFFER,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaDisbursedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
} from '@/test-support/application-fixtures';

// console-ux "Every consequential action ends with a status notice", every Scenario, driven through the real
// case page and the real Server Actions. Only the API client and the Next.js runtime are faked. A success is
// followed by the page revalidating, which the tests stand in for by rendering the page again with the case as
// the API would now return it.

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
  return {
    ...actual,
    getApplication: vi.fn(),
    recommendApplication: vi.fn(),
    decideApplication: vi.fn(),
    prepareOffer: vi.fn(),
    acceptOffer: vi.fn(),
    submitBooking: vi.fn(),
    checkBooking: vi.fn(),
    retryBooking: vi.fn(),
    retryDisbursement: vi.fn(),
  };
});

import {
  acceptOffer,
  ApiProblem,
  checkBooking,
  decideApplication,
  getApplication,
  prepareOffer,
  recommendApplication,
  retryBooking,
  retryDisbursement,
  submitBooking,
} from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const recommendMock = vi.mocked(recommendApplication);
const decideMock = vi.mocked(decideApplication);
const prepareMock = vi.mocked(prepareOffer);
const acceptMock = vi.mocked(acceptOffer);
const submitMock = vi.mocked(submitBooking);
const checkMock = vi.mocked(checkBooking);
const retryBookingMock = vi.mocked(retryBooking);
const retryDisbursementMock = vi.mocked(retryDisbursement);

const PAOLO = { displayName: 'Paolo Tan', roleLabel: 'Loan officer' } as const;
const RINA_AUTHORITY: ViewerAuthorityView = { maxAmount: '250000.00', grades: ['A', 'B', 'C'], covers: true, reason: null };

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
  recommender: PAOLO,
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

const DECLINE: ApproverDecisionView = {
  ...APPROVAL,
  id: '7e000000-0000-4000-8000-000000004002',
  decision: 'decline',
  amount: null,
  tenorMonths: null,
  grade: null,
  authority: null,
  reasonCode: 'RVW_AFFORDABILITY',
  reasonText: "Affordability: a lower instalment fits the applicant's income.",
};

const outage = (sequence: number) => bookingAttempt({ sequence, requestKind: sequence === 1 ? 'check' : 'booking_retry' });

function joelRecommended(overrides: Partial<ApplicationDetail> = {}): ApplicationDetail {
  return joelReferredCase({
    status: 'RECOMMENDED',
    version: 4,
    recommendations: [COUNTER_OFFER],
    viewerAuthority: RINA_AUTHORITY,
    actions: { ...NO_CASE_ACTIONS, decide: true },
    pricing: { monthlyAddOnRatePercent: '1.6000', processingFeeRatePercent: '2.0000' },
    ...overrides,
  });
}

function bookingResult(status: BookingActionResult['status']): BookingActionResult {
  return { applicationId: MARIA_CASE_ID, status, version: 7, outcome: [] };
}

async function renderCase(application: ApplicationDetail) {
  getMock.mockResolvedValue(application);
  return render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve({}) }));
}

async function showCaseAgain(view: ReturnType<typeof render>, application: ApplicationDetail): Promise<void> {
  getMock.mockResolvedValue(application);
  view.rerender(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve({}) }));
}

function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function enter(element: HTMLElement, value: string): void {
  fireEvent.change(element, { target: { value } });
}

const alertCount = (): number => screen.queryAllByRole('alert').length;

/** The notice is the one live region outside every panel. */
function noticeRegion(): HTMLElement {
  const regions = screen.getAllByRole('status').filter((region) => region.closest('section') === null);
  expect(regions).toHaveLength(1);
  return regions[0] as HTMLElement;
}

function noticeText(): string {
  return noticeRegion().textContent ?? '';
}

/** One action the person takes on a case: the case before, the way to press through it, and the case after. */
interface Flow {
  readonly before: () => ApplicationDetail;
  readonly mockSuccess: (status?: BookingActionResult['status']) => void;
  readonly mockRefusal: (error: ApiProblem) => void;
  readonly press: () => void;
  readonly sent: () => ReturnType<typeof vi.fn>;
}

function confirmWith(openName: string, confirmName: string): void {
  click(screen.getByRole('button', { name: openName }));
  click(screen.getByRole('button', { name: confirmName }));
}

const RECOMMEND: Flow = {
  before: () => joelReferredCase({ actions: { ...NO_CASE_ACTIONS, recommend: true } }),
  mockSuccess: () => recommendMock.mockResolvedValue(joelRecommended()),
  mockRefusal: (error) => recommendMock.mockRejectedValue(error),
  press: () => {
    click(screen.getByRole('radio', { name: 'Counter-offer' }));
    enter(screen.getByLabelText('Counter-offer amount (PHP)'), '120000');
    enter(screen.getByLabelText('Counter-offer tenor (months)'), '36');
    enter(screen.getByLabelText('Reason (required)'), 'RVW_AFFORDABILITY');
    enter(screen.getByLabelText('Note (required)'), 'Lower instalment fits his take-home pay.');
    confirmWith('Send recommendation', 'Confirm recommendation');
  },
  sent: () => recommendMock,
};

const APPROVE: Flow = {
  before: () => joelRecommended(),
  mockSuccess: () => decideMock.mockResolvedValue(joelRecommended()),
  mockRefusal: (error) => decideMock.mockRejectedValue(error),
  press: () => confirmWith('Approve', 'Confirm approval'),
  sent: () => decideMock,
};

const DECLINE_FLOW: Flow = {
  ...APPROVE,
  press: () => {
    enter(screen.getByLabelText('Reason (required to decline)'), 'RVW_AFFORDABILITY');
    enter(screen.getByLabelText('Note (required to decline or return)'), 'Too high for the income.');
    confirmWith('Decline', 'Confirm decline');
  },
};

const PREPARE_OFFER: Flow = {
  before: () => mariaApprovedCase({ actions: { ...NO_CASE_ACTIONS, prepareOffer: true } }),
  mockSuccess: () => prepareMock.mockResolvedValue({ offer: MARIA_OFFER, existing: false }),
  mockRefusal: (error) => prepareMock.mockRejectedValue(error),
  press: () => click(screen.getByRole('button', { name: 'Prepare offer' })),
  sent: () => prepareMock,
};

const ACCEPT_OFFER: Flow = {
  before: () => mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } }),
  mockSuccess: () => acceptMock.mockResolvedValue(mariaOfferAcceptedCase()),
  mockRefusal: (error) => acceptMock.mockRejectedValue(error),
  press: () => {
    click(screen.getByRole('checkbox', { name: 'The borrower accepted this offer.' }));
    confirmWith('Record acceptance and e-signature', 'Confirm acceptance');
  },
  sent: () => acceptMock,
};

const SUBMIT_BOOKING: Flow = {
  before: () => mariaOfferAcceptedCase({ actions: CAN_SUBMIT_BOOKING }),
  mockSuccess: (status = 'BOOKING_PENDING_CHECK') => submitMock.mockResolvedValue(bookingResult(status)),
  mockRefusal: (error) => submitMock.mockRejectedValue(error),
  press: () => {
    enter(screen.getByRole('textbox', { name: /Destination account/ }), MARIA_DESTINATION);
    confirmWith('Submit booking for check', 'Confirm submit');
  },
  sent: () => submitMock,
};

const CHECK_BOOKING: Flow = {
  before: () => mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING }),
  mockSuccess: (status = 'DISBURSED') => checkMock.mockResolvedValue(bookingResult(status)),
  mockRefusal: (error) => checkMock.mockRejectedValue(error),
  press: () => confirmWith('Check, book and disburse', 'Confirm and book'),
  sent: () => checkMock,
};

const RETRY_BOOKING: Flow = {
  before: () => mariaBookingFailedCase([outage(1)], { actions: CAN_RETRY_BOOKING }),
  mockSuccess: (status = 'DISBURSED') => retryBookingMock.mockResolvedValue(bookingResult(status)),
  mockRefusal: (error) => retryBookingMock.mockRejectedValue(error),
  press: () => confirmWith('Retry booking', 'Confirm retry'),
  sent: () => retryBookingMock,
};

const RETRY_DISBURSEMENT: Flow = {
  before: () => mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)], { actions: CAN_RETRY_DISBURSEMENT }),
  mockSuccess: (status = 'DISBURSED') => retryDisbursementMock.mockResolvedValue(bookingResult(status)),
  mockRefusal: (error) => retryDisbursementMock.mockRejectedValue(error),
  press: () => confirmWith('Retry disbursement', 'Confirm retry'),
  sent: () => retryDisbursementMock,
};

/** Runs the action through the real Server Action, then shows the case as it is after. */
async function succeed(
  flow: Flow,
  after: ApplicationDetail,
  status?: BookingActionResult['status'],
): Promise<{ readonly alertsBefore: number }> {
  flow.mockSuccess(status);
  const view = await renderCase(flow.before());
  const alertsBefore = alertCount();
  flow.press();
  await waitFor(() => expect(flow.sent()).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
  await showCaseAgain(view, after);
  return { alertsBefore };
}

beforeEach(() => {
  for (const mock of [getMock, recommendMock, decideMock, prepareMock, acceptMock, submitMock, checkMock, retryBookingMock, retryDisbursementMock]) {
    mock.mockReset();
  }
  nav.redirect.mockClear();
  nav.revalidatePath.mockReset();
});
afterEach(cleanup);

describe('console-ux: Every consequential action ends with a status notice', () => {
  describe('Scenario: Recommendation sent', () => {
    it('shows "Recommendation sent. An approver decides next." once the case is RECOMMENDED', async () => {
      await succeed(RECOMMEND, joelRecommended({ viewerAuthority: null, actions: NO_CASE_ACTIONS }));

      await waitFor(() => expect(noticeText()).toBe('Recommendation sent. An approver decides next.'));
    });
  });

  describe('Scenario: Approval within authority', () => {
    it('shows the approved amount and tenor from the approval, formatted as pesos', async () => {
      const after = joelReferredCase({
        status: 'APPROVED',
        version: 5,
        recommendations: [COUNTER_OFFER],
        approverDecisions: [APPROVAL],
        viewerAuthority: null,
        actions: NO_CASE_ACTIONS,
      });
      await succeed(APPROVE, after);

      await waitFor(() =>
        expect(noticeText()).toBe('Approved ₱120,000.00 over 36 months. The loan officer prepares the offer next.'),
      );
    });

    it('words the amount from the approval, not from the case request of 200000.00 over 24 months', async () => {
      const after = joelReferredCase({
        status: 'APPROVED',
        version: 5,
        recommendations: [COUNTER_OFFER],
        approverDecisions: [APPROVAL],
        viewerAuthority: null,
        actions: NO_CASE_ACTIONS,
      });
      await succeed(APPROVE, after);

      await waitFor(() => expect(noticeText()).not.toBe(''));
      expect(noticeText()).not.toContain('200,000.00');
      expect(noticeText()).not.toContain('24 months');
    });
  });

  describe('Scenario: Approver declines', () => {
    it('shows "Case declined. No further action is needed." once the case is DECLINED', async () => {
      const after = joelReferredCase({
        status: 'DECLINED',
        version: 5,
        recommendations: [COUNTER_OFFER],
        approverDecisions: [DECLINE],
        viewerAuthority: null,
        actions: NO_CASE_ACTIONS,
      });
      await succeed(DECLINE_FLOW, after);

      await waitFor(() => expect(noticeText()).toBe('Case declined. No further action is needed.'));
    });
  });

  describe('Scenario: Return lands on the case list with a notice', () => {
    it('sends the browser to the case list with the allow-listed notice, and the case page shows no notice of its own', async () => {
      decideMock.mockResolvedValue(joelRecommended());
      // A redirect throws in Next.js; here it returns, so the Server Action's own result can be seen.
      nav.redirect.mockImplementationOnce((() => undefined) as never);
      await renderCase(joelRecommended());
      enter(screen.getByLabelText('Note (required to decline or return)'), 'Check the payslip.');

      confirmWith('Return to loan officer', 'Confirm return');

      await waitFor(() => expect(nav.redirect).toHaveBeenCalledWith('/cases?notice=returned'));
      expect(noticeText()).toBe('');
    });
  });

  describe('Scenario: Offer prepared', () => {
    it('shows "Offer prepared. Record the borrower\'s acceptance next." once the offer is stored', async () => {
      await succeed(PREPARE_OFFER, mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } }));

      await waitFor(() => expect(noticeText()).toBe("Offer prepared. Record the borrower's acceptance next."));
    });
  });

  describe('Scenario: Acceptance recorded', () => {
    it('shows "Acceptance recorded. Loan operations books the loan next." once the case is OFFER_ACCEPTED', async () => {
      await succeed(ACCEPT_OFFER, mariaOfferAcceptedCase());

      await waitFor(() => expect(noticeText()).toBe('Acceptance recorded. Loan operations books the loan next.'));
    });
  });

  describe('Scenario: Booking submitted', () => {
    it('shows "Booking submitted. A loan operations supervisor checks it next." once the case is BOOKING_PENDING_CHECK', async () => {
      await succeed(SUBMIT_BOOKING, mariaPendingCheckCase());

      await waitFor(() => expect(noticeText()).toBe('Booking submitted. A loan operations supervisor checks it next.'));
    });
  });

  describe('Scenario: Check books and pays out', () => {
    it('shows "Booked as <account number> and paid out." once the case is DISBURSED', async () => {
      await succeed(CHECK_BOOKING, mariaDisbursedCase());

      await waitFor(() => expect(noticeText()).toBe(`Booked as ${MARIA_ACCOUNT_NUMBER} and paid out.`));
    });
  });

  describe('Scenario: Check books but the payout fails', () => {
    it('shows the account number and "The payout did not go through. See Disbursement." while the case stays BOOKED', async () => {
      await succeed(CHECK_BOOKING, mariaBookedCase([payoutUnavailable(2, 'timeout', MARIA_ACCOUNT_NUMBER)]), 'BOOKED');

      await waitFor(() =>
        expect(noticeText()).toBe(`Booked as ${MARIA_ACCOUNT_NUMBER}. The payout did not go through. See Disbursement.`),
      );
    });
  });

  describe('Scenario: Check leaves the booking failed', () => {
    it('keeps the existing failure explanation and shows "The booking did not go through. See Booking failed."', async () => {
      await succeed(CHECK_BOOKING, mariaBookingFailedCase([outage(1)]), 'BOOKING_FAILED');

      await waitFor(() => expect(noticeText()).toBe('The booking did not go through. See Booking failed.'));
      expect(screen.getByRole('region', { name: 'Booking failed' })).toBeVisible();
    });
  });

  describe('Scenario: A retry that does not succeed is not a success', () => {
    it('shows the existing retry message and no notice when a booking retry leaves the case BOOKING_FAILED', async () => {
      retryBookingMock.mockResolvedValue(bookingResult('BOOKING_FAILED'));
      await renderCase(RETRY_BOOKING.before());
      const alertsBefore = alertCount();

      RETRY_BOOKING.press();

      const panel = await screen.findByRole('region', { name: 'Booking failed' });
      await waitFor(() => expect(within(panel).getByText(BOOKING_MESSAGES.retryDidNotSucceed)).toBeVisible());
      expect(panel).toHaveTextContent(BOOKING_MESSAGES.retryDidNotSucceed);
      expect(noticeText()).toBe('');
      expect(alertCount()).toBe(alertsBefore + 1);
    });

    it('shows the existing retry message and no notice when a payout retry leaves the case BOOKED', async () => {
      retryDisbursementMock.mockResolvedValue(bookingResult('BOOKED'));
      await renderCase(RETRY_DISBURSEMENT.before());

      RETRY_DISBURSEMENT.press();

      await waitFor(() => expect(screen.getByText(BOOKING_MESSAGES.retryDidNotSucceed)).toBeVisible());
      expect(noticeText()).toBe('');
    });

    it('shows no notice when the retry leaves the case failed even though the page then re-renders it as failed', async () => {
      retryBookingMock.mockResolvedValue(bookingResult('BOOKING_FAILED'));
      const view = await renderCase(RETRY_BOOKING.before());

      RETRY_BOOKING.press();
      await waitFor(() => expect(screen.getByText(BOOKING_MESSAGES.retryDidNotSucceed)).toBeVisible());
      await showCaseAgain(view, mariaBookingFailedCase([outage(1), outage(2)], { actions: CAN_RETRY_BOOKING }));

      expect(noticeText()).toBe('');
    });

    it('does count a booking retry that books the loan as a success', async () => {
      await succeed(RETRY_BOOKING, mariaDisbursedCase());

      await waitFor(() => expect(noticeText()).toBe(`Booked as ${MARIA_ACCOUNT_NUMBER} and paid out.`));
    });

    it('does count a booking retry that books the loan but not the payout as a success with the payout caveat', async () => {
      await succeed(RETRY_BOOKING, mariaBookedCase([payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER)]), 'BOOKED');

      await waitFor(() =>
        expect(noticeText()).toBe(`Booked as ${MARIA_ACCOUNT_NUMBER}. The payout did not go through. See Disbursement.`),
      );
    });
  });

  describe('Scenario: Payout retry succeeds', () => {
    it('shows "Payout sent. The case is disbursed." once the case is DISBURSED', async () => {
      await succeed(RETRY_DISBURSEMENT, mariaDisbursedCase());

      await waitFor(() => expect(noticeText()).toBe('Payout sent. The case is disbursed.'));
    });
  });

  describe('Scenario: Refused action shows no notice', () => {
    const refusals: readonly (readonly [string, Flow])[] = [
      ['recommend', RECOMMEND],
      ['approve', APPROVE],
      ['decline', DECLINE_FLOW],
      ['prepare offer', PREPARE_OFFER],
      ['accept offer', ACCEPT_OFFER],
      ['submit booking', SUBMIT_BOOKING],
      ['check booking', CHECK_BOOKING],
      ['retry booking', RETRY_BOOKING],
      ['retry disbursement', RETRY_DISBURSEMENT],
    ];

    it.each(refusals)('the API refuses %s with CONCURRENT_UPDATE: the existing refusal with "Reload", and no notice', async (_name, flow) => {
      flow.mockRefusal(new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'The case is at version 9, not 4.'));
      await renderCase(flow.before());
      const alertsBefore = alertCount();

      flow.press();

      // The retry panels already show an alert for the failure, so the refusal is found by its Reload control.
      expect(await screen.findByRole('link', { name: 'Reload' })).toBeVisible();
      expect(noticeText()).toBe('');
      expect(alertCount()).toBe(alertsBefore + 1);
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it.each(refusals)('a simulated outage (503) on %s shows its error and no notice', async (_name, flow) => {
      flow.mockRefusal(
        new ApiProblem(HTTP_STATUS.ServiceUnavailable, ProblemCode.DependencyUnavailable, 'Simulated service is unavailable (outage).'),
      );
      await renderCase(flow.before());
      const alertsBefore = alertCount();

      flow.press();

      await waitFor(() => expect(alertCount()).toBe(alertsBefore + 1));
      expect(noticeText()).toBe('');
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('keeps the notice of an earlier success when a later action is refused, and does not replace it', async () => {
      const view = await renderCase(PREPARE_OFFER.before());
      PREPARE_OFFER.mockSuccess();
      PREPARE_OFFER.press();
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
      await showCaseAgain(view, ACCEPT_OFFER.before());
      await waitFor(() => expect(noticeText()).toBe("Offer prepared. Record the borrower's acceptance next."));

      ACCEPT_OFFER.mockRefusal(new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'stale'));
      ACCEPT_OFFER.press();

      await screen.findByRole('alert');
      expect(noticeText()).toBe("Offer prepared. Record the borrower's acceptance next.");
    });
  });

  describe('Scenario: Notices add no alert', () => {
    const successes: readonly (readonly [string, Flow, () => ApplicationDetail])[] = [
      ['recommend', RECOMMEND, () => joelRecommended({ viewerAuthority: null, actions: NO_CASE_ACTIONS })],
      [
        'approve',
        APPROVE,
        () =>
          joelReferredCase({
            status: 'APPROVED',
            version: 5,
            recommendations: [COUNTER_OFFER],
            approverDecisions: [APPROVAL],
            viewerAuthority: null,
            actions: NO_CASE_ACTIONS,
          }),
      ],
      ['prepare offer', PREPARE_OFFER, () => mariaApprovedCase({ offer: MARIA_OFFER, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } })],
      ['accept offer', ACCEPT_OFFER, () => mariaOfferAcceptedCase()],
      ['submit booking', SUBMIT_BOOKING, () => mariaPendingCheckCase()],
      ['check booking', CHECK_BOOKING, () => mariaDisbursedCase()],
      ['retry disbursement', RETRY_DISBURSEMENT, () => mariaDisbursedCase()],
    ];

    it.each(successes)('after %s the page has the alerts of the new case and none for the notice', async (_name, flow, after) => {
      await succeed(flow, after());
      await waitFor(() => expect(noticeText()).not.toBe(''));
      const withNotice = alertCount();
      expect(noticeRegion()).not.toHaveAttribute('role', 'alert');

      cleanup();
      await renderCase(after());

      expect(withNotice).toBe(alertCount());
    });
  });
});
