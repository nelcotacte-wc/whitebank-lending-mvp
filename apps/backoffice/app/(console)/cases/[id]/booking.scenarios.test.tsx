import type * as ApiClient from '@/lib/api-client';
import {
  type ApplicationDetail,
  type BookingActionResult,
  BOOKING_MESSAGES,
  HTTP_STATUS,
  ProblemCode,
  REVIEW_MESSAGES,
} from '@whitebank-lending-mvp/core/api';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bookingAttempt,
  bookingOf,
  CAN_CHECK_BOOKING,
  CAN_RETRY_BOOKING,
  CAN_SUBMIT_BOOKING,
  MARIA_ACCOUNT_NUMBER,
  MARIA_CASE_ID,
  MARIA_DESTINATION,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  mariaPendingCheckCase,
  NO_CASE_ACTIONS,
} from '@/test-support/application-fixtures';

// Scenarios of loan-booking (the case page: submit the booking, check it, and explain and retry a failed booking),
// driven through the real case page and the real Server Actions. Only the API client and the Next.js runtime are faked.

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
    submitBooking: vi.fn(),
    checkBooking: vi.fn(),
    retryBooking: vi.fn(),
    retryDisbursement: vi.fn(),
  };
});

import { ApiProblem, checkBooking, getApplication, retryBooking, submitBooking } from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const submitMock = vi.mocked(submitBooking);
const checkMock = vi.mocked(checkBooking);
const retryMock = vi.mocked(retryBooking);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const SUBMIT_ACTION = 'Submit booking for check';
const CHECK_ACTION = 'Check, book and disburse';
const RETRY_BOOKING_ACTION = 'Retry booking';
const SELF_CHECK_TITLE = "You can't check your own booking";
const MAKER_LINE = 'You prepared this booking; a different user must check it.';
const ESCALATE = "Retrying will not help. Escalate this case; it can't be resolved in this release.";

const SUBMIT_CONFIRMATION =
  'Submit booking for Maria Santos: ₱150,000.00 over 24 months, 24 × ₱8,050.00. Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee, paid to synthetic account 100200300401. A loan operations supervisor must check it.';
const CHECK_CONFIRMATION =
  'Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401 (Simulated disbursement). Prepared by Marco Bautista.';

const TIMEOUT_MESSAGE =
  'Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account.';
const OUTAGE_MESSAGE = 'Core banking (simulated) is unavailable (outage). No account was created. Retry the booking when it is back.';
const REJECTED_MESSAGE = `Core banking (simulated) refused the booking (ALREADY_BOOKED, account SIM-LA-100001). ${ESCALATE}`;
const MISMATCH_MESSAGE = `The account core banking (simulated) created doesn't match the accepted offer (interest). Account SIM-LA-100002. ${ESCALATE}`;

const outageAttempt = (sequence: number) =>
  bookingAttempt({ sequence, requestKind: sequence === 1 ? 'check' : 'booking_retry', createdAt: `2026-11-28T06:0${sequence}:00.000Z` });
const timeoutAttempt = bookingAttempt({ sequence: 1, unavailableCause: 'timeout' });
const rejectedAttempt = bookingAttempt({
  sequence: 1,
  outcome: 'rejected',
  unavailableCause: null,
  rejectionCode: 'ALREADY_BOOKED',
  accountNumber: 'SIM-LA-100001',
});
const mismatchAttempt = bookingAttempt({
  sequence: 1,
  outcome: 'mismatch',
  unavailableCause: null,
  mismatchFields: ['interest'],
  accountNumber: 'SIM-LA-100002',
});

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

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function allClasses(container: HTMLElement): string[] {
  return [...container.querySelectorAll('*')].map((element) => element.getAttribute('class') ?? '');
}

/** The case-page section (panel card) that holds the given text. */
function panelWith(text: string | RegExp): HTMLElement {
  const section = screen.getAllByText(text)[0]?.closest('section');
  if (!section) {
    throw new Error(`No panel holds ${String(text)}`);
  }
  return section;
}

function confirmButton(dialog: HTMLElement): HTMLElement {
  const button = within(dialog).getAllByRole('button').find((candidate) => candidate.textContent?.trim() !== 'Cancel');
  if (!button) {
    throw new Error('The confirmation has no confirm button');
  }
  return button;
}

function destinationField(): HTMLElement {
  return screen.getByLabelText(/destination/i);
}

function enterDestination(value: string): void {
  fireEvent.change(destinationField(), { target: { value } });
}

function openSubmitConfirmation(destination = MARIA_DESTINATION): HTMLElement {
  enterDestination(destination);
  click(screen.getByRole('button', { name: SUBMIT_ACTION }));
  return screen.getByRole('dialog');
}

/** The check panel: the section that says who prepared the booking ("Prepared by" and the maker's name). */
function checkPanel(): HTMLElement {
  return panelWith('Prepared by');
}

/** The one action of the check panel (Ella's). */
function checkAction(): HTMLElement {
  return within(checkPanel()).getByRole('button', { name: new RegExp(`^(${CHECK_ACTION}|Booking…)$`) });
}

function openCheckConfirmation(): HTMLElement {
  click(checkAction());
  return screen.getByRole('dialog');
}

function openRetryConfirmation(): HTMLElement {
  click(screen.getByRole('button', { name: RETRY_BOOKING_ACTION }));
  return screen.getByRole('dialog');
}

function submitResult(): BookingActionResult {
  return { applicationId: MARIA_CASE_ID, status: 'BOOKING_PENDING_CHECK', version: 5, outcome: bookingOf(MARIA_DESTINATION) };
}

function checkResult(): BookingActionResult {
  return { applicationId: MARIA_CASE_ID, status: 'DISBURSED', version: 7, outcome: [] };
}

function retryResult(): BookingActionResult {
  return { applicationId: MARIA_CASE_ID, status: 'DISBURSED', version: 7, outcome: [] };
}

const asMarco = (overrides: Partial<ApplicationDetail> = {}) => mariaOfferAcceptedCase({ actions: CAN_SUBMIT_BOOKING, ...overrides });
const asElla = (overrides: Partial<ApplicationDetail> = {}) => mariaPendingCheckCase({ actions: CAN_CHECK_BOOKING, ...overrides });
/** The API says who is viewing: Marco prepared the booking and may not check it. */
const pendingAsMarco = () =>
  mariaPendingCheckCase({ actions: NO_CASE_ACTIONS, booking: bookingOf(MARIA_DESTINATION, { viewerIsMaker: true }) });
/** A viewer who is not the maker but whose role cannot check: the API names no maker line for them. */
const pendingAsOtherWithoutCheck = () =>
  mariaPendingCheckCase({ actions: NO_CASE_ACTIONS, booking: bookingOf(MARIA_DESTINATION, { viewerIsMaker: false }) });
const failedAsMarco = (attempts = [timeoutAttempt], overrides: Partial<ApplicationDetail> = {}) =>
  mariaBookingFailedCase(attempts, { actions: CAN_RETRY_BOOKING, ...overrides });

beforeEach(() => {
  getMock.mockReset();
  submitMock.mockReset();
  checkMock.mockReset();
  retryMock.mockReset();
  nav.redirect.mockClear();
  nav.revalidatePath.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('loan-booking: the case page lets loan operations submit the booking after a confirmation', () => {
  describe('Scenario: Booking panel for Marco', () => {
    it('shows the checklist with all three items complete', async () => {
      await renderCase(asMarco());

      const panel = panelWith(SUBMIT_ACTION);
      const items = within(panel).getAllByRole('listitem');
      expect(items).toHaveLength(3);
      expect(items[0]).toHaveTextContent(/auto-approved/i);
      expect(items[1]).toHaveTextContent(/offer accepted/i);
      expect(items[2]).toHaveTextContent(/signed with the simulated e-signature/i);
      expect(panel).not.toHaveTextContent(/not (yet )?(done|complete)|missing|incomplete/i);
    });

    it('shows the e-signature reference starting "SIM-ES-" in the checklist', async () => {
      await renderCase(asMarco());

      expect(within(panelWith(SUBMIT_ACTION)).getByText(/SIM-ES-0123456789AB/)).toBeVisible();
    });

    it('shows a destination field labelled "Synthetic"', async () => {
      await renderCase(asMarco());

      const panel = panelWith(SUBMIT_ACTION);
      expect(destinationField()).toBeVisible();
      expect(within(panel).getByText('Synthetic')).toBeVisible();
    });

    it('shows the action "Submit booking for check"', async () => {
      await renderCase(asMarco());

      expect(screen.getByRole('button', { name: SUBMIT_ACTION })).toBeEnabled();
    });

    it('shows the offer figures and the net proceeds after the fee', async () => {
      await renderCase(asMarco());

      const panel = panelWith(SUBMIT_ACTION);
      expect(panel).toHaveTextContent('₱150,000.00');
      expect(panel).toHaveTextContent('24 months');
      expect(panel).toHaveTextContent('24 × ₱8,050.00');
      expect(panel).toHaveTextContent('₱147,000.00');
      expect(panel).toHaveTextContent('₱3,000.00');
    });
  });

  describe('Scenario: Submit confirmation', () => {
    it('shows the exact confirmation naming the figures, the net proceeds and the synthetic account', async () => {
      await renderCase(asMarco());

      const dialog = openSubmitConfirmation('100200300401');

      expect(within(dialog).getByText(SUBMIT_CONFIRMATION)).toBeVisible();
    });

    it('sends nothing until Marco confirms', async () => {
      await renderCase(asMarco());

      openSubmitConfirmation();

      expect(submitMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('sends nothing when Marco cancels the confirmation, and closes it', async () => {
      await renderCase(asMarco());
      const dialog = openSubmitConfirmation();

      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(submitMock).not.toHaveBeenCalled();
    });

    it('sends the case version, the destination exactly as typed and a UUID key once Marco confirms', async () => {
      submitMock.mockResolvedValue(submitResult());
      await renderCase(asMarco());
      const dialog = openSubmitConfirmation('100200300401');

      click(confirmButton(dialog));

      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1));
      expect(submitMock).toHaveBeenCalledWith(MARIA_CASE_ID, { version: 4, destinationAccount: '100200300401' }, expect.stringMatching(UUID));
    });

    it('asks the page to re-read the case after the API accepts the booking', async () => {
      submitMock.mockResolvedValue(submitResult());
      await renderCase(asMarco());
      const dialog = openSubmitConfirmation();

      click(confirmButton(dialog));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${MARIA_CASE_ID}`));
    });

    it('reads "Booking pending check" once the case comes back submitted', async () => {
      await renderCase(mariaPendingCheckCase({ actions: NO_CASE_ACTIONS }));

      expect(screen.getAllByText('Booking pending check').length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: SUBMIT_ACTION })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Invalid destination in the form', () => {
    it('shows "Enter a synthetic account number of 10 to 16 digits." for "12345"', async () => {
      await renderCase(asMarco());

      enterDestination('12345');
      click(screen.getByRole('button', { name: SUBMIT_ACTION }));

      expect(await screen.findByText(BOOKING_MESSAGES.destinationAccountInvalid)).toBeVisible();
      expect(BOOKING_MESSAGES.destinationAccountInvalid).toBe('Enter a synthetic account number of 10 to 16 digits.');
    });

    it('sends no request for "12345"', async () => {
      await renderCase(asMarco());

      enterDestination('12345');
      click(screen.getByRole('button', { name: SUBMIT_ACTION }));
      await screen.findByText(BOOKING_MESSAGES.destinationAccountInvalid);

      expect(submitMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('opens no confirmation for "12345"', async () => {
      await renderCase(asMarco());

      enterDestination('12345');
      click(screen.getByRole('button', { name: SUBMIT_ACTION }));
      await screen.findByText(BOOKING_MESSAGES.destinationAccountInvalid);

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it.each([
      ['9 digits', '100200300'],
      ['17 digits', '10020030040100000'],
      ['letters among the digits', '10020030040A'],
      ['separators', '1002-0030-0401'],
      ['spaces', '1002 0030 0401'],
    ])('refuses a destination of %s without sending anything', async (_name, value) => {
      await renderCase(asMarco());

      enterDestination(value);
      click(screen.getByRole('button', { name: SUBMIT_ACTION }));

      expect(await screen.findByText(BOOKING_MESSAGES.destinationAccountInvalid)).toBeVisible();
      expect(submitMock).not.toHaveBeenCalled();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    it('refuses an empty destination without sending anything', async () => {
      await renderCase(asMarco());

      click(screen.getByRole('button', { name: SUBMIT_ACTION }));

      expect(await screen.findByText(BOOKING_MESSAGES.destinationAccountInvalid)).toBeVisible();
      expect(submitMock).not.toHaveBeenCalled();
    });

    it.each([
      ['10 digits', '1002003004'],
      ['16 digits', '1002003004010000'],
    ])('accepts a destination of %s on the limit and asks for confirmation', async (_name, value) => {
      await renderCase(asMarco());

      const dialog = openSubmitConfirmation(value);

      expect(within(dialog).getByText(new RegExp(`paid to synthetic account ${value}\\.`))).toBeVisible();
      expect(screen.queryByText(BOOKING_MESSAGES.destinationAccountInvalid)).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Stale page on submit', () => {
    async function confirmOnStalePage() {
      submitMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'The case was changed by another request.'),
      );
      await renderCase(asMarco());
      const dialog = openSubmitConfirmation();
      click(confirmButton(dialog));
      return screen.findByRole('alert');
    }

    it('says the case changed', async () => {
      const alert = await confirmOnStalePage();

      expect(alert).toHaveTextContent(REVIEW_MESSAGES.caseChanged);
    });

    it('tells Marco to reload the case, with a link to it', async () => {
      const alert = await confirmOnStalePage();

      expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
    });

    it('does not re-read the case or show it as submitted', async () => {
      await confirmOnStalePage();

      expect(nav.revalidatePath).not.toHaveBeenCalled();
      expect(screen.queryByText('Booking pending check')).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Other roles see no submit action', () => {
    it('shows Ella Reyes (supervisor) no "Submit booking for check"', async () => {
      await renderCase(mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS }));

      expect(screen.queryByRole('button', { name: SUBMIT_ACTION })).not.toBeInTheDocument();
    });

    it('shows Paolo Tan (loan officer) no "Submit booking for check"', async () => {
      await renderCase(mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS }));

      expect(screen.queryByRole('button', { name: SUBMIT_ACTION })).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/destination/i)).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Submit button disabled while pending', () => {
    it('sends exactly one submit request when Marco double-clicks the confirm button', async () => {
      const pending = deferred<BookingActionResult>();
      submitMock.mockReturnValue(pending.promise);
      await renderCase(asMarco());
      const confirm = confirmButton(openSubmitConfirmation());

      click(confirm);
      click(confirm);

      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1));
      pending.resolve(submitResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledTimes(1));
      expect(submitMock).toHaveBeenCalledTimes(1);
    });

    it('keeps the action disabled until the response arrives', async () => {
      const pending = deferred<BookingActionResult>();
      submitMock.mockReturnValue(pending.promise);
      await renderCase(asMarco());

      click(confirmButton(openSubmitConfirmation()));

      await waitFor(() => expect(submitMock).toHaveBeenCalledTimes(1));
      const actions = screen.getAllByRole('button', { name: /submit/i });
      for (const action of actions) {
        expect(action).toBeDisabled();
      }
      expect(nav.revalidatePath).not.toHaveBeenCalled();
      pending.resolve(submitResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
      await waitFor(() => {
        for (const action of screen.getAllByRole('button', { name: /submit/i })) {
          expect(action).toBeEnabled();
        }
      });
    });
  });

  describe('Scenario: Booking panel at phone width', () => {
    // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the
    // structure that keeps a 360 px screen from scrolling sideways.
    it('has the checklist, the figures, the destination field and the action in the markup', async () => {
      await renderCase(asMarco());

      const panel = panelWith(SUBMIT_ACTION);
      expect(within(panel).getAllByRole('listitem')).toHaveLength(3);
      expect(panel).toHaveTextContent('24 × ₱8,050.00');
      expect(panel).toHaveTextContent('₱147,000.00');
      expect(destinationField()).toBeVisible();
      expect(within(panel).getByRole('button', { name: SUBMIT_ACTION })).toBeVisible();
    });

    it('makes "Submit booking for check" full width on a phone', async () => {
      await renderCase(asMarco());

      expect(screen.getByRole('button', { name: SUBMIT_ACTION })).toHaveClass('w-full');
    });

    it('uses no fixed pixel widths and no horizontal scroll container', async () => {
      const { container } = await renderCase(asMarco());

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets the confirmation shrink to the screen and stack its buttons on a phone', async () => {
      await renderCase(asMarco());

      const dialog = openSubmitConfirmation();

      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });

    it('keeps the same checklist, figures and action for a 1280 px screen (no part is hidden by a breakpoint)', async () => {
      const { container } = await renderCase(asMarco());

      const panel = panelWith(SUBMIT_ACTION);
      for (const element of [panel, ...panel.querySelectorAll('*')]) {
        expect(element.getAttribute('class') ?? '').not.toMatch(/(^|\s)(hidden|sm:hidden|md:hidden|lg:hidden)(\s|$)/);
      }
      expect(container).toHaveTextContent('Submit booking for check');
    });
  });
});

describe('loan-booking: the case page lets a different supervisor check the booking after a confirmation', () => {
  describe('Scenario: Check panel for Ella', () => {
    it('shows "Prepared by" with the maker\'s name, Marco Bautista', async () => {
      await renderCase(asElla());

      const panel = checkPanel();
      expect(within(panel).getByText('Prepared by')).toBeVisible();
      expect(within(panel).getByText('Marco Bautista')).toBeVisible();
    });

    it('shows the figures: "₱150,000.00 over 24 months" and "24 × ₱8,050.00"', async () => {
      await renderCase(asElla());

      const panel = checkPanel();
      expect(panel).toHaveTextContent('₱150,000.00 over 24 months');
      expect(panel).toHaveTextContent('24 × ₱8,050.00');
    });

    it('shows the net proceeds "₱147,000.00" after the "₱3,000.00" processing fee', async () => {
      await renderCase(asElla());

      const panel = checkPanel();
      expect(panel).toHaveTextContent('₱147,000.00');
      expect(panel).toHaveTextContent('₱3,000.00');
      expect(panel).toHaveTextContent(/net proceeds/i);
    });

    it('shows the destination "100200300401" labelled "Synthetic"', async () => {
      await renderCase(asElla());

      const panel = checkPanel();
      expect(panel).toHaveTextContent('100200300401');
      expect(within(panel).getByText('Synthetic')).toBeVisible();
    });
  });

  describe('Scenario: Check confirmation', () => {
    it('shows "Book and disburse?" with the exact confirmation text', async () => {
      await renderCase(asElla());

      const dialog = openCheckConfirmation();

      expect(within(dialog).getByText(/Book and disburse\?/)).toBeVisible();
      expect(dialog).toHaveTextContent(CHECK_CONFIRMATION);
    });

    it('titles the dialog "Book and disburse this loan?" so it says the payout follows', async () => {
      await renderCase(asElla());

      expect(within(openCheckConfirmation()).getByRole('heading', { name: 'Book and disburse this loan?' })).toBeVisible();
    });

    it('sends nothing until Ella confirms', async () => {
      await renderCase(asElla());

      openCheckConfirmation();

      expect(checkMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('sends nothing when Ella cancels the confirmation', async () => {
      await renderCase(asElla());
      const dialog = openCheckConfirmation();

      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(checkMock).not.toHaveBeenCalled();
    });

    it('sends the check with the case version and a UUID key once Ella confirms', async () => {
      checkMock.mockResolvedValue(checkResult());
      await renderCase(asElla());
      const dialog = openCheckConfirmation();

      click(confirmButton(dialog));

      await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(1));
      expect(checkMock).toHaveBeenCalledWith(MARIA_CASE_ID, { version: 5 }, expect.stringMatching(UUID));
    });

    it('asks the page to re-read the case after the check', async () => {
      checkMock.mockResolvedValue(checkResult());
      await renderCase(asElla());
      const dialog = openCheckConfirmation();

      click(confirmButton(dialog));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${MARIA_CASE_ID}`));
    });
  });

  describe('Scenario: Check button disabled while pending', () => {
    it('sends exactly one check request when Ella double-clicks the confirm button', async () => {
      const pending = deferred<BookingActionResult>();
      checkMock.mockReturnValue(pending.promise);
      await renderCase(asElla());
      const confirm = confirmButton(openCheckConfirmation());

      click(confirm);
      click(confirm);

      await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(1));
      pending.resolve(checkResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledTimes(1));
      expect(checkMock).toHaveBeenCalledTimes(1);
    });

    it('keeps the check action disabled until the response arrives', async () => {
      const pending = deferred<BookingActionResult>();
      checkMock.mockReturnValue(pending.promise);
      await renderCase(asElla());

      click(confirmButton(openCheckConfirmation()));

      await waitFor(() => expect(checkMock).toHaveBeenCalledTimes(1));
      expect(checkAction()).toBeDisabled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
      pending.resolve(checkResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
      await waitFor(() => expect(checkAction()).toBeEnabled());
    });
  });

  describe('Scenario: The maker sees no check action', () => {
    it('shows Marco Bautista (the maker) no button in the check panel', async () => {
      await renderCase(pendingAsMarco());

      expect(within(checkPanel()).queryAllByRole('button')).toHaveLength(0);
    });

    it('shows Marco Bautista the line "You prepared this booking; a different user must check it."', async () => {
      await renderCase(pendingAsMarco());

      expect(screen.getByText(MAKER_LINE)).toBeVisible();
    });

    it('shows Ella Reyes, who is not the maker, no such line', async () => {
      await renderCase(asElla());

      expect(screen.queryByText(MAKER_LINE)).not.toBeInTheDocument();
    });

    it('says the offer figures are missing, not that another supervisor must check, when Ella may check but the case has no offer', async () => {
      await renderCase(asElla({ offer: null }));

      const panel = checkPanel();
      expect(within(panel).getByRole('alert')).toHaveTextContent('The offer figures for this booking are missing');
      expect(within(panel).queryByText('A loan operations supervisor other than the maker must check this booking.')).not.toBeInTheDocument();
      expect(within(panel).queryByText(MAKER_LINE)).not.toBeInTheDocument();
      expect(within(panel).queryAllByRole('button')).toHaveLength(0);
    });

    it('still shows the booking\'s processing fee and net proceeds when the offer is missing', async () => {
      await renderCase(asElla({ offer: null }));

      const panel = checkPanel();
      expect(within(panel).getByRole('alert')).toHaveTextContent('The offer figures for this booking are missing');
      expect(within(panel).getByText('Processing fee').nextElementSibling).toHaveTextContent('₱3,000.00');
      expect(within(panel).getByText('Net proceeds').nextElementSibling).toHaveTextContent('₱147,000.00');
    });

    it('shows a viewer who is not the maker but cannot check the other-than-the-maker line, not the maker line', async () => {
      await renderCase(pendingAsOtherWithoutCheck());

      expect(screen.queryByText(MAKER_LINE)).not.toBeInTheDocument();
      expect(within(checkPanel()).getByText('A loan operations supervisor other than the maker must check this booking.')).toBeVisible();
      expect(within(checkPanel()).queryAllByRole('button')).toHaveLength(0);
    });
  });

  describe('Scenario: Self-check refusal shown on the page', () => {
    async function confirmRefusedCheck() {
      checkMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Forbidden, ProblemCode.SelfCheckNotAllowed, BOOKING_MESSAGES.selfCheck));
      await renderCase(asElla());
      click(confirmButton(openCheckConfirmation()));
      return screen.findByRole('alert');
    }

    it('shows "You can\'t check your own booking"', async () => {
      const alert = await confirmRefusedCheck();

      expect(alert).toHaveTextContent(SELF_CHECK_TITLE);
    });

    it('shows "You prepared this booking; a different user must check it."', async () => {
      const alert = await confirmRefusedCheck();

      expect(alert).toHaveTextContent(MAKER_LINE);
    });

    it('still reads "Booking pending check" and does not re-read the case', async () => {
      await confirmRefusedCheck();

      expect(screen.getAllByText('Booking pending check').length).toBeGreaterThan(0);
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });
  });

  describe('Scenario: Booked account shown as simulated', () => {
    it('shows the loan account number "SIM-LA-" followed by 6 digits', async () => {
      await renderCase(mariaBookedCase([], { actions: NO_CASE_ACTIONS }));

      const shown = screen.getAllByText(/^SIM-LA-\d{6}$/);
      expect(shown.length).toBeGreaterThan(0);
      expect(shown[0]).toHaveTextContent(MARIA_ACCOUNT_NUMBER);
    });

    it('labels the loan account "Simulated"', async () => {
      await renderCase(mariaBookedCase([], { actions: NO_CASE_ACTIONS }));

      const panel = panelWith(/^SIM-LA-\d{6}$/);
      expect(within(panel).getAllByText('Simulated').length).toBeGreaterThan(0);
      expect(panel).toHaveTextContent('Simulated core banking');
    });
  });

  describe('Scenario: Check panel at phone width', () => {
    it('has the maker, figures, net proceeds, destination and the check action in the markup', async () => {
      await renderCase(asElla());

      const panel = checkPanel();
      expect(panel).toHaveTextContent('Marco Bautista');
      expect(panel).toHaveTextContent('24 × ₱8,050.00');
      expect(panel).toHaveTextContent('₱147,000.00');
      expect(panel).toHaveTextContent('100200300401');
      expect(checkAction()).toBeVisible();
    });

    it('makes the check action full width on a phone', async () => {
      await renderCase(asElla());

      expect(checkAction()).toHaveClass('w-full');
    });

    it('uses no fixed pixel widths and no horizontal scroll container', async () => {
      const { container } = await renderCase(asElla());

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets the confirmation shrink to the screen and stack its buttons on a phone', async () => {
      await renderCase(asElla());

      const dialog = openCheckConfirmation();

      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });

    it('lets the long maker name and destination wrap instead of overflowing', async () => {
      const LONG = 'Marco Bautista-'.concat('Longname'.repeat(10));
      await renderCase(
        asElla({ booking: bookingOf('1002003004010000', { maker: { displayName: LONG, roleLabel: 'Loan operations' } }) }),
      );

      expect(screen.getAllByText(new RegExp(LONG))[0]?.className).toMatch(/break-(words|all)/);
    });
  });
});

describe('loan-booking: the case page explains a failed booking and offers a retry only when it can help', () => {
  describe('Scenario: Timeout shown to loan operations', () => {
    it('shows "Booking failed"', async () => {
      await renderCase(failedAsMarco([timeoutAttempt]));

      expect(screen.getAllByText('Booking failed').length).toBeGreaterThan(0);
    });

    it('shows the timeout message: not confirmed, the outcome is unknown, a retry with the same key is safe', async () => {
      await renderCase(failedAsMarco([timeoutAttempt]));

      expect(screen.getByText(TIMEOUT_MESSAGE)).toBeVisible();
    });

    it('shows the action "Retry booking"', async () => {
      await renderCase(failedAsMarco([timeoutAttempt]));

      expect(screen.getByRole('button', { name: RETRY_BOOKING_ACTION })).toBeEnabled();
    });
  });

  describe('Scenario: Outage shown, and the supervisor gets no retry', () => {
    it('shows the outage message to Ella Reyes', async () => {
      await renderCase(mariaBookingFailedCase([outageAttempt(1)], { actions: NO_CASE_ACTIONS }));

      expect(screen.getByText(OUTAGE_MESSAGE)).toBeVisible();
    });

    it('announces the failed booking as an error, not as information', async () => {
      await renderCase(mariaBookingFailedCase([outageAttempt(1)], { actions: NO_CASE_ACTIONS }));

      expect(screen.getByRole('alert')).toHaveTextContent(OUTAGE_MESSAGE);
    });

    it('shows Ella Reyes no "Retry booking" action', async () => {
      await renderCase(mariaBookingFailedCase([outageAttempt(1)], { actions: NO_CASE_ACTIONS }));

      expect(screen.queryByRole('button', { name: RETRY_BOOKING_ACTION })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Retry confirmation', () => {
    it('says the booking is retried with the same key', async () => {
      await renderCase(failedAsMarco());

      const dialog = openRetryConfirmation();

      expect(dialog).toHaveTextContent(/same key/i);
    });

    it('says the retry cannot create a second account', async () => {
      await renderCase(failedAsMarco());

      const dialog = openRetryConfirmation();

      expect(dialog).toHaveTextContent(/cannot create a second account/i);
    });

    it('sends nothing until Marco confirms', async () => {
      await renderCase(failedAsMarco());

      openRetryConfirmation();

      expect(retryMock).not.toHaveBeenCalled();
    });

    it('sends the retry with the case version 6 and a UUID key once Marco confirms', async () => {
      retryMock.mockResolvedValue(retryResult());
      await renderCase(failedAsMarco());
      const dialog = openRetryConfirmation();

      click(confirmButton(dialog));

      await waitFor(() => expect(retryMock).toHaveBeenCalledTimes(1));
      expect(retryMock).toHaveBeenCalledWith(MARIA_CASE_ID, { version: 6 }, expect.stringMatching(UUID));
    });

    it('sends nothing when Marco cancels the confirmation', async () => {
      await renderCase(failedAsMarco());
      const dialog = openRetryConfirmation();

      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(retryMock).not.toHaveBeenCalled();
    });

    it('tells Marco to reload when the API says the case changed under him', async () => {
      retryMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'Changed.'));
      await renderCase(failedAsMarco());
      click(confirmButton(openRetryConfirmation()));

      const message = await screen.findByText(REVIEW_MESSAGES.caseChanged);

      const alert = message.closest('[role="alert"]') as HTMLElement;
      expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
    });

    it('shows the API reason when the API says retrying cannot help', async () => {
      const detail = BOOKING_MESSAGES.retryNotAvailable('mismatch');
      retryMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.RetryNotAvailable, detail));
      await renderCase(failedAsMarco());
      click(confirmButton(openRetryConfirmation()));

      expect(await screen.findByText(detail)).toBeVisible();
      expect(detail).toContain('Retrying will not help. Escalate this case.');
    });
  });

  describe('Scenario: Retry booking button disabled while pending', () => {
    it('sends exactly one retry request when Marco double-clicks the confirm button', async () => {
      const pending = deferred<BookingActionResult>();
      retryMock.mockReturnValue(pending.promise);
      await renderCase(failedAsMarco());
      const confirm = confirmButton(openRetryConfirmation());

      click(confirm);
      click(confirm);

      await waitFor(() => expect(retryMock).toHaveBeenCalledTimes(1));
      pending.resolve(retryResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledTimes(1));
      expect(retryMock).toHaveBeenCalledTimes(1);
    });

    it('keeps the retry action disabled until the response arrives', async () => {
      const pending = deferred<BookingActionResult>();
      retryMock.mockReturnValue(pending.promise);
      await renderCase(failedAsMarco());

      click(confirmButton(openRetryConfirmation()));

      await waitFor(() => expect(retryMock).toHaveBeenCalledTimes(1));
      for (const action of screen.getAllByRole('button', { name: /retry/i })) {
        expect(action).toBeDisabled();
      }
      pending.resolve(retryResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalled());
      await waitFor(() => {
        for (const action of screen.getAllByRole('button', { name: /retry/i })) {
          expect(action).toBeEnabled();
        }
      });
    });
  });

  describe('Scenario: Rejected shown with no action', () => {
    it('shows the refusal naming ALREADY_BOOKED and the existing account, and to escalate', async () => {
      await renderCase(failedAsMarco([rejectedAttempt], { actions: NO_CASE_ACTIONS }));

      expect(screen.getByText(REJECTED_MESSAGE)).toBeVisible();
    });

    it('shows Marco Bautista no "Retry booking" action', async () => {
      await renderCase(failedAsMarco([rejectedAttempt], { actions: NO_CASE_ACTIONS }));

      expect(screen.queryByRole('button', { name: RETRY_BOOKING_ACTION })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Mismatch shown with no action', () => {
    it('shows the mismatch on "interest", the account SIM-LA-100002 and to escalate', async () => {
      await renderCase(failedAsMarco([mismatchAttempt], { actions: NO_CASE_ACTIONS }));

      expect(screen.getByText(MISMATCH_MESSAGE)).toBeVisible();
    });

    it('shows Marco Bautista no "Retry booking" action', async () => {
      await renderCase(failedAsMarco([mismatchAttempt], { actions: NO_CASE_ACTIONS }));

      expect(screen.queryByRole('button', { name: RETRY_BOOKING_ACTION })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Attempts listed on the page', () => {
    const twoOutages = () => failedAsMarco([outageAttempt(1), outageAttempt(2)]);

    it('lists both attempts with their cause', async () => {
      await renderCase(twoOutages());

      const panel = panelWith(OUTAGE_MESSAGE);
      const attempts = within(panel).getAllByRole('listitem');
      expect(attempts).toHaveLength(2);
      for (const attempt of attempts) {
        expect(attempt).toHaveTextContent(/outage/);
      }
    });

    it('lists both attempts with their time', async () => {
      await renderCase(twoOutages());

      const panel = panelWith(OUTAGE_MESSAGE);
      const times = [...panel.querySelectorAll('time')].map((time) => time.getAttribute('datetime'));
      expect(times).toEqual(expect.arrayContaining(['2026-11-28T06:01:00.000Z', '2026-11-28T06:02:00.000Z']));
    });

    it('shows one "Booking pending check → Booking failed" entry in the history', async () => {
      await renderCase(twoOutages(), 'history');

      const history = screen.getAllByRole('listitem').filter((item) => /Booking pending check\s*→\s*to\s*Booking failed/.test(item.textContent ?? ''));
      expect(history).toHaveLength(1);
    });
  });

  describe('Scenario: Failed booking panel at phone width', () => {
    it('has the message, the attempts and "Retry booking" in the markup', async () => {
      await renderCase(failedAsMarco([outageAttempt(1), { ...timeoutAttempt, sequence: 2 }]));

      const panel = panelWith(TIMEOUT_MESSAGE);
      expect(panel).toHaveTextContent('Booking not confirmed by core banking (simulated)');
      expect(within(panel).getAllByRole('listitem')).toHaveLength(2);
      expect(within(panel).getByRole('button', { name: RETRY_BOOKING_ACTION })).toBeVisible();
    });

    it('makes "Retry booking" full width on a phone', async () => {
      await renderCase(failedAsMarco());

      expect(screen.getByRole('button', { name: RETRY_BOOKING_ACTION })).toHaveClass('w-full');
    });

    it('uses no fixed pixel widths and no horizontal scroll container', async () => {
      const { container } = await renderCase(failedAsMarco([timeoutAttempt, outageAttempt(2)]));

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('lets the long message wrap instead of overflowing', async () => {
      await renderCase(failedAsMarco());

      expect(screen.getByText(TIMEOUT_MESSAGE).className).toMatch(/break-(words|all)/);
    });

    it('lets a long account number in the rejected message wrap', async () => {
      const LONG = 'SIM-LA-'.concat('9'.repeat(60));
      await renderCase(failedAsMarco([{ ...rejectedAttempt, accountNumber: LONG }], { actions: NO_CASE_ACTIONS }));

      const message = screen.getByText(new RegExp(LONG));
      expect(message.className).toMatch(/break-(words|all)/);
    });
  });
});
