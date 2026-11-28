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
  bookSucceeded,
  CAN_RETRY_DISBURSEMENT,
  checkedBookingOf,
  JOEL_ACCOUNT,
  JOEL_ACCOUNT_NUMBER,
  JOEL_CASE_ID,
  JOEL_DESTINATION,
  JOEL_OFFER,
  joelDisbursedCase,
  joelOfferAcceptedCase,
  MARIA_ACCOUNT_NUMBER,
  MARIA_CASE_ID,
  mariaBookedCase,
  mariaDisbursedCase,
  NO_CASE_ACTIONS,
  payoutUnavailable,
  RECORDS_AGREE,
} from '@/test-support/application-fixtures';

// Scenarios of loan-disbursement (the case page: loan account and schedule, the disbursement, whether the records
// agree, and the payout retry), driven through the real case page and the real Server Actions. Only the API client
// and the Next.js runtime are faked.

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
    retryDisbursement: vi.fn(),
  };
});

import { ApiProblem, getApplication, retryDisbursement } from '@/lib/api-client';
import CasePage from './page';

const getMock = vi.mocked(getApplication);
const retryMock = vi.mocked(retryDisbursement);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const RETRY_ACTION = 'Retry disbursement';
const ESCALATE = "Retrying will not help. Escalate this case; it can't be resolved in this release.";

const OUTAGE_STATUS =
  'Booked, not yet disbursed. Disbursement (simulated) is unavailable (outage). Retry the disbursement; the same key cannot pay twice.';
const NOT_STARTED_STATUS = 'Booked, payout not started. Retry the disbursement; the same key cannot pay twice.';

const MARIA_OUTAGE = () => payoutUnavailable(2, 'outage', MARIA_ACCOUNT_NUMBER);

const amountMismatch = bookingAttempt({
  sequence: 2,
  kind: 'disburse',
  outcome: 'mismatch',
  unavailableCause: null,
  mismatchFields: ['amount'],
  accountNumber: MARIA_ACCOUNT_NUMBER,
  resultingStatus: 'BOOKED',
});
const alreadyDisbursed = bookingAttempt({
  sequence: 2,
  kind: 'disburse',
  outcome: 'rejected',
  unavailableCause: null,
  rejectionCode: 'ALREADY_DISBURSED',
  accountNumber: MARIA_ACCOUNT_NUMBER,
  resultingStatus: 'BOOKED',
});

/** Maria Santos, BOOKED after a payout outage, as Marco Bautista (loan operations) sees it. */
const bookedAfterOutage = (overrides: Partial<ApplicationDetail> = {}) =>
  mariaBookedCase([MARIA_OUTAGE()], { actions: CAN_RETRY_DISBURSEMENT, ...overrides });

/** Joel Reyes, BOOKED after a payout mismatch on the amount. */
function joelBookedAfterMismatch(): ApplicationDetail {
  return joelOfferAcceptedCase({
    status: 'BOOKED',
    version: 6,
    booking: checkedBookingOf(JOEL_DESTINATION, [
      bookSucceeded(JOEL_ACCOUNT_NUMBER, '117600.00', '2400.00'),
      { ...amountMismatch, accountNumber: JOEL_ACCOUNT_NUMBER },
    ]),
    loanAccount: { status: 'available', account: JOEL_ACCOUNT },
    recordsAgree: {
      ...RECORDS_AGREE,
      payoutAndLoanAccount: { agrees: false, differingFields: ['amount'], text: 'Differs: amount' },
    },
    actions: NO_CASE_ACTIONS,
  });
}

async function renderCase(application: ApplicationDetail) {
  getMock.mockResolvedValue(application);
  return render(await CasePage({ params: Promise.resolve({ id: application.id }), searchParams: Promise.resolve({}) }));
}

/** The user-event package is not a dependency of this app, so the tests drive the DOM with fireEvent. */
function click(element: HTMLElement): void {
  element.focus();
  fireEvent.click(element);
}

function deferred<Value>() {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((res) => {
    resolve = res;
  });
  return { promise, resolve };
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

const loanAccountPanel = () => panelWith('Account number');
const disbursementPanel = () => panelWith('Processing fee deducted');
const recordsAgreePanel = () => panelWith(/^Compared with the simulated core banking and disbursement records/);

/** What the "Records agree" panel says for one comparison, by its label. */
function comparisonText(label: string): string {
  const row = within(recordsAgreePanel()).getByText(label).closest('div');
  return row?.querySelector('dd')?.textContent ?? '';
}

/** The tbody rows of the schedule table inside a panel; each is one instalment. */
function scheduleRows(panel: HTMLElement): HTMLElement[] {
  const table = within(panel).getByRole('table');
  return within(table).getAllByRole('row').slice(1);
}

function cells(row: HTMLElement): string[] {
  return [...row.querySelectorAll('th, td')].map((cell) => cell.textContent ?? '');
}

function confirmButton(dialog: HTMLElement): HTMLElement {
  const button = within(dialog).getAllByRole('button').find((candidate) => candidate.textContent?.trim() !== 'Cancel');
  if (!button) {
    throw new Error('The confirmation has no confirm button');
  }
  return button;
}

function openRetryConfirmation(): HTMLElement {
  click(screen.getByRole('button', { name: RETRY_ACTION }));
  return screen.getByRole('dialog');
}

function retryResult(): BookingActionResult {
  return { applicationId: MARIA_CASE_ID, status: 'DISBURSED', version: 7, outcome: [] };
}

beforeEach(() => {
  getMock.mockReset();
  retryMock.mockReset();
  nav.redirect.mockClear();
  nav.revalidatePath.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('loan-disbursement: the case page shows the loan account and schedule read from the simulated core', () => {
  describe('Scenario: F1 loan account and schedule', () => {
    it('shows the account number "SIM-LA-" followed by six digits', async () => {
      await renderCase(mariaDisbursedCase());

      const panel = loanAccountPanel();
      expect(within(panel).getByText(/^SIM-LA-\d{6}$/)).toHaveTextContent(MARIA_ACCOUNT_NUMBER);
    });

    it('shows the value date and the maturity date', async () => {
      await renderCase(mariaDisbursedCase());

      const panel = loanAccountPanel();
      expect(within(panel).getByText('Value date').nextElementSibling).toHaveTextContent('1 Dec 2026');
      expect(within(panel).getByText('Maturity date').nextElementSibling).toHaveTextContent('1 Dec 2028');
    });

    it('shows 24 schedule lines', async () => {
      await renderCase(mariaDisbursedCase());

      expect(scheduleRows(loanAccountPanel())).toHaveLength(24);
    });

    it('shows on every line the due date, the instalment "₱8,050.00", the principal part "₱6,250.00" and the interest part "₱1,800.00"', async () => {
      await renderCase(mariaDisbursedCase());

      const rows = scheduleRows(loanAccountPanel());
      for (const row of rows) {
        expect(cells(row).slice(2)).toEqual(['₱8,050.00', '₱6,250.00', '₱1,800.00']);
      }
      expect(cells(rows[0] as HTMLElement).slice(0, 2)).toEqual(['1', '1 Jan 2027']);
      expect(cells(rows[23] as HTMLElement).slice(0, 2)).toEqual(['24', '1 Dec 2028']);
    });

    it('carries a "Simulated" label naming "Simulated core banking"', async () => {
      await renderCase(mariaDisbursedCase());

      const panel = loanAccountPanel();
      expect(within(panel).getByText('Simulated')).toBeVisible();
      expect(within(panel).getByText('Simulated core banking')).toBeVisible();
    });
  });

  describe('Scenario: F2 schedule with its last line', () => {
    it('shows 36 lines', async () => {
      await renderCase(joelDisbursedCase());

      expect(scheduleRows(loanAccountPanel())).toHaveLength(36);
    });

    it('shows lines 1 to 35 with instalment "₱5,253.33", principal part "₱3,333.33" and interest part "₱1,920.00"', async () => {
      await renderCase(joelDisbursedCase());

      const rows = scheduleRows(loanAccountPanel()).slice(0, 35);
      expect(rows).toHaveLength(35);
      for (const row of rows) {
        expect(cells(row).slice(2)).toEqual(['₱5,253.33', '₱3,333.33', '₱1,920.00']);
      }
    });

    it('shows line 36 due 15 Dec 2029 with instalment "₱5,253.45", principal part "₱3,333.45" and interest part "₱1,920.00"', async () => {
      await renderCase(joelDisbursedCase());

      const last = scheduleRows(loanAccountPanel())[35] as HTMLElement;
      expect(cells(last)).toEqual(['36', '15 Dec 2029', '₱5,253.45', '₱3,333.45', '₱1,920.00']);
    });

    it('shows the value date 15 Dec 2026 and the maturity date 15 Dec 2029', async () => {
      await renderCase(joelDisbursedCase());

      const panel = loanAccountPanel();
      expect(within(panel).getByText('Value date').nextElementSibling).toHaveTextContent('15 Dec 2026');
      expect(within(panel).getByText('Maturity date').nextElementSibling).toHaveTextContent('15 Dec 2029');
    });
  });

  describe('Scenario: Loan account on a booked case whose payout failed', () => {
    it('shows her account and its 24 schedule lines', async () => {
      await renderCase(bookedAfterOutage());

      const panel = loanAccountPanel();
      expect(within(panel).getByText(MARIA_ACCOUNT_NUMBER)).toBeVisible();
      expect(scheduleRows(panel)).toHaveLength(24);
    });
  });

  describe('Scenario: Core unavailable when the page loads (page part)', () => {
    const unavailable = (cause: 'outage' | 'timeout', accountNumber: string) => ({
      status: 'unavailable' as const,
      cause,
      accountNumber,
    });

    it('says the loan account details are unavailable, the cause (outage) and the booked account', async () => {
      await renderCase(mariaDisbursedCase({ loanAccount: unavailable('outage', MARIA_ACCOUNT_NUMBER) }));

      expect(
        screen.getByText(
          `Loan account details are unavailable right now: core banking (simulated) is unavailable (outage). The account ${MARIA_ACCOUNT_NUMBER} is booked.`,
        ),
      ).toBeVisible();
    });

    it('still shows the case, its disbursement and no schedule', async () => {
      await renderCase(mariaDisbursedCase({ loanAccount: unavailable('outage', MARIA_ACCOUNT_NUMBER) }));

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('APP-1001');
      expect(disbursementPanel()).toHaveTextContent('₱147,000.00');
      expect(screen.queryByRole('table', { name: /repayment schedule/i })).not.toBeInTheDocument();
      expect(screen.queryByText('Value date')).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Core times out when the page loads (page part)', () => {
    it('says core banking (simulated) is unavailable (timeout) and names the booked account, with the rest of the case', async () => {
      await renderCase(
        joelDisbursedCase({ loanAccount: { status: 'unavailable', cause: 'timeout', accountNumber: JOEL_ACCOUNT_NUMBER } }),
      );

      expect(
        screen.getByText(
          `Loan account details are unavailable right now: core banking (simulated) is unavailable (timeout). The account ${JOEL_ACCOUNT_NUMBER} is booked.`,
        ),
      ).toBeVisible();
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('APP-1002');
      expect(disbursementPanel()).toHaveTextContent('₱117,600.00');
    });
  });
});

describe('loan-disbursement: the case page shows the disbursement', () => {
  describe('Scenario: F1 disbursement panel', () => {
    it('shows the reference "SIM-DB-" followed by six digits', async () => {
      await renderCase(mariaDisbursedCase());

      expect(within(disbursementPanel()).getByText(/^SIM-DB-\d{6}$/)).toBeVisible();
    });

    it('shows the net amount "₱147,000.00" and the processing fee deducted "₱3,000.00"', async () => {
      await renderCase(mariaDisbursedCase());

      const panel = disbursementPanel();
      expect(within(panel).getByText('Net amount').nextElementSibling).toHaveTextContent('₱147,000.00');
      expect(within(panel).getByText('Processing fee deducted').nextElementSibling).toHaveTextContent('₱3,000.00');
    });

    it('shows the destination "100200300401" labelled "Synthetic"', async () => {
      await renderCase(mariaDisbursedCase());

      const destination = within(disbursementPanel()).getByText('Destination account').nextElementSibling;
      expect(destination).toHaveTextContent('100200300401');
      expect(destination).toHaveTextContent('Synthetic');
    });

    it('shows the time of the payout', async () => {
      await renderCase(mariaDisbursedCase());

      const time = within(disbursementPanel()).getByText('Disbursed').nextElementSibling?.querySelector('time');
      expect(time).toHaveAttribute('datetime', '2026-11-28T06:00:05.000Z');
    });

    it('carries a "Simulated" label naming "Simulated disbursement"', async () => {
      await renderCase(mariaDisbursedCase());

      const panel = disbursementPanel();
      expect(within(panel).getByText('Simulated')).toBeVisible();
      expect(within(panel).getByText('Simulated disbursement')).toBeVisible();
    });
  });

  describe('Scenario: F2 disbursement panel', () => {
    it('shows the net amount "₱117,600.00", the processing fee deducted "₱2,400.00" and the destination "100200300402" labelled "Synthetic"', async () => {
      await renderCase(joelDisbursedCase());

      const panel = disbursementPanel();
      expect(within(panel).getByText('Net amount').nextElementSibling).toHaveTextContent('₱117,600.00');
      expect(within(panel).getByText('Processing fee deducted').nextElementSibling).toHaveTextContent('₱2,400.00');
      const destination = within(panel).getByText('Destination account').nextElementSibling;
      expect(destination).toHaveTextContent('100200300402');
      expect(destination).toHaveTextContent('Synthetic');
    });
  });

  describe('Scenario: Net amount and fee are shown (page part)', () => {
    it('shows the disbursement panel with the net amount "₱147,000.00" and the fee deducted "₱3,000.00"', async () => {
      await renderCase(mariaDisbursedCase());

      const panel = disbursementPanel();
      expect(panel).toHaveTextContent('₱147,000.00');
      expect(panel).toHaveTextContent('₱3,000.00');
    });
  });

  describe('Scenario: Status reads clearly', () => {
    it('reads "Disbursed" on a disbursed case', async () => {
      await renderCase(mariaDisbursedCase());

      const header = screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement;
      expect(within(header).getByText('Disbursed')).toBeVisible();
    });

    it('reads "Booked" with "Booked, not yet disbursed" on a booked case whose payout failed', async () => {
      await renderCase(bookedAfterOutage());

      const header = screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement;
      expect(within(header).getByText('Booked')).toBeVisible();
      expect(within(panelWith(/^Booked, not yet disbursed/)).getByText(/^Booked, not yet disbursed/)).toBeVisible();
    });
  });

  describe('Scenario: Failed payout on the case page', () => {
    it('announces the failed payout as an error', async () => {
      await renderCase(bookedAfterOutage());

      expect(screen.getByRole('alert')).toHaveTextContent(OUTAGE_STATUS);
    });

    it('reads "Booked, not yet disbursed. Disbursement (simulated) is unavailable (outage). Retry the disbursement; the same key cannot pay twice."', async () => {
      await renderCase(bookedAfterOutage());

      expect(screen.getByText(OUTAGE_STATUS)).toBeVisible();
    });

    it('lists the payout attempt with its time and cause', async () => {
      await renderCase(bookedAfterOutage());

      const attempts = within(panelWith(OUTAGE_STATUS)).getAllByRole('listitem');
      expect(attempts).toHaveLength(1);
      expect(attempts[0]).toHaveTextContent('outage');
      expect(attempts[0]?.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:00:00.000Z');
    });

    it('Retry while the service is still unavailable: lists both failed payout attempts, each with its time and cause', async () => {
      const retried = { ...payoutUnavailable(3, 'outage', MARIA_ACCOUNT_NUMBER), createdAt: '2026-11-28T07:30:00.000Z' };
      await renderCase(mariaBookedCase([MARIA_OUTAGE(), retried], { actions: CAN_RETRY_DISBURSEMENT }));

      const attempts = within(panelWith(OUTAGE_STATUS)).getAllByRole('listitem');
      expect(attempts).toHaveLength(2);
      expect(attempts[0]).toHaveTextContent('outage');
      expect(attempts[0]?.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T06:00:00.000Z');
      expect(attempts[1]).toHaveTextContent('outage');
      expect(attempts[1]?.querySelector('time')).toHaveAttribute('datetime', '2026-11-28T07:30:00.000Z');
    });

    it('numbers the payout attempts 1 and 2, counted apart from the booking attempt before them', async () => {
      const retried = { ...payoutUnavailable(3, 'outage', MARIA_ACCOUNT_NUMBER), createdAt: '2026-11-28T07:30:00.000Z' };
      await renderCase(mariaBookedCase([MARIA_OUTAGE(), retried], { actions: CAN_RETRY_DISBURSEMENT }));

      const attempts = within(panelWith(OUTAGE_STATUS)).getAllByRole('listitem');
      expect(attempts[0]).toHaveTextContent(/^Attempt 1: failed/);
      expect(attempts[1]).toHaveTextContent(/^Attempt 2: failed/);
    });

    it('shows a "Retry disbursement" action', async () => {
      await renderCase(bookedAfterOutage());

      expect(screen.getByRole('button', { name: RETRY_ACTION })).toBeEnabled();
    });

    it('names the timeout cause when the payout timed out', async () => {
      await renderCase(mariaBookedCase([payoutUnavailable(2, 'timeout', MARIA_ACCOUNT_NUMBER)], { actions: CAN_RETRY_DISBURSEMENT }));

      expect(screen.getByText(/^Booked, not yet disbursed\. Disbursement \(simulated\) did not answer in time \(timeout\)/)).toBeVisible();
    });
  });

  describe('Scenario: Booked case whose payout never started (page part)', () => {
    it('shows it as a status, not an error, since no payout failed', async () => {
      await renderCase(mariaBookedCase([], { actions: CAN_RETRY_DISBURSEMENT }));

      expect(screen.getByText(NOT_STARTED_STATUS).closest('[role="status"]')).not.toBeNull();
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('reads "Booked, payout not started. Retry the disbursement; the same key cannot pay twice."', async () => {
      await renderCase(mariaBookedCase([], { actions: CAN_RETRY_DISBURSEMENT }));

      expect(screen.getByText(NOT_STARTED_STATUS)).toBeVisible();
    });

    it('shows a "Retry disbursement" action', async () => {
      await renderCase(mariaBookedCase([], { actions: CAN_RETRY_DISBURSEMENT }));

      expect(screen.getByRole('button', { name: RETRY_ACTION })).toBeEnabled();
    });

    it('lists no payout attempt', async () => {
      await renderCase(mariaBookedCase([], { actions: CAN_RETRY_DISBURSEMENT }));

      expect(within(panelWith(NOT_STARTED_STATUS)).queryAllByRole('listitem')).toHaveLength(0);
    });
  });

  describe('Scenario: Payout amount differs (page part)', () => {
    const mismatched = () => mariaBookedCase([amountMismatch], { actions: NO_CASE_ACTIONS });

    it('names the differing field "amount" and the account number', async () => {
      await renderCase(mismatched());

      const message = panelWith(/Booked, not yet disbursed/);
      expect(message).toHaveTextContent('(amount)');
      expect(message).toHaveTextContent(MARIA_ACCOUNT_NUMBER);
    });

    it('says "Retrying will not help. Escalate this case; it can\'t be resolved in this release."', async () => {
      await renderCase(mismatched());

      expect(screen.getByText(new RegExp(ESCALATE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
    });

    it('shows no retry action', async () => {
      await renderCase(mismatched());

      expect(screen.queryByRole('button', { name: RETRY_ACTION })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: The service already holds a payout for the account (page part)', () => {
    const refused = () => mariaBookedCase([alreadyDisbursed], { actions: NO_CASE_ACTIONS });

    it('shows the code ALREADY_DISBURSED', async () => {
      await renderCase(refused());

      expect(panelWith(/ALREADY_DISBURSED/)).toHaveTextContent('ALREADY_DISBURSED');
    });

    it('says "Retrying will not help. Escalate this case; it can\'t be resolved in this release."', async () => {
      await renderCase(refused());

      expect(screen.getByText(new RegExp(ESCALATE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))).toBeVisible();
    });

    it('shows no "Retry disbursement" action', async () => {
      await renderCase(refused());

      expect(screen.queryByRole('button', { name: RETRY_ACTION })).not.toBeInTheDocument();
    });

    it('still reads "Booked, not yet disbursed"', async () => {
      await renderCase(refused());

      expect(screen.getByText(/^Booked, not yet disbursed\./)).toBeVisible();
    });
  });
});

describe('loan-disbursement: the case page shows whether the records agree', () => {
  describe('Scenario: F1 records agree', () => {
    it('shows "Agrees" for decision and offer, offer and loan account, and payout and loan account', async () => {
      await renderCase(mariaDisbursedCase());

      expect(comparisonText('Decision or approved terms and the offer')).toBe('Agrees');
      expect(comparisonText('Offer and the loan account')).toBe('Agrees');
      expect(comparisonText('Payout and the loan account')).toBe('Agrees');
    });
  });

  describe('Scenario: F2 records agree, every schedule line included', () => {
    it('shows each of the three comparisons as "Agrees" next to the 36 schedule lines', async () => {
      await renderCase(joelDisbursedCase());

      expect(comparisonText('Decision or approved terms and the offer')).toBe('Agrees');
      expect(comparisonText('Offer and the loan account')).toBe('Agrees');
      expect(comparisonText('Payout and the loan account')).toBe('Agrees');
      expect(scheduleRows(loanAccountPanel())).toHaveLength(36);
    });
  });

  describe('Scenario: Payout that differs is shown', () => {
    const differs = () =>
      mariaBookedCase([amountMismatch], {
        actions: NO_CASE_ACTIONS,
        recordsAgree: {
          ...RECORDS_AGREE,
          payoutAndLoanAccount: { agrees: false, differingFields: ['amount'], text: 'Differs: amount' },
        },
      });

    it('reads "Differs: amount" for the payout and loan account comparison', async () => {
      await renderCase(differs());

      expect(comparisonText('Payout and the loan account')).toBe('Differs: amount');
    });

    it('reads "Agrees" for the other two comparisons', async () => {
      await renderCase(differs());

      expect(comparisonText('Decision or approved terms and the offer')).toBe('Agrees');
      expect(comparisonText('Offer and the loan account')).toBe('Agrees');
    });
  });

  describe('Scenario: Dates are not compared', () => {
    const quotedEarlier = () => joelDisbursedCase({ offer: { ...JOEL_OFFER, valueDate: '2026-12-14', maturityDate: '2029-12-14' } });

    it('reads "Agrees" for offer and loan account although the quote was for 14 Dec and the loan was booked for 15 Dec', async () => {
      await renderCase(quotedEarlier());

      expect(comparisonText('Offer and the loan account')).toBe('Agrees');
      expect(within(loanAccountPanel()).getByText('Value date').nextElementSibling).toHaveTextContent('15 Dec 2026');
    });

    it('says that due dates are not compared', async () => {
      await renderCase(quotedEarlier());

      expect(recordsAgreePanel()).toHaveTextContent('Due dates are not.');
    });
  });

  describe('Scenario: Records agree is not shown before a booking', () => {
    it('shows no "Records agree" section on a case that is not booked', async () => {
      await renderCase(joelOfferAcceptedCase({ actions: NO_CASE_ACTIONS }));

      expect(screen.queryByText('Records agree')).not.toBeInTheDocument();
    });
  });
});

describe('loan-disbursement: the case page retries a payout only after a confirmation, at phone and desktop width', () => {
  describe('Scenario: Retry confirmation', () => {
    it('shows "₱147,000.00" in the confirmation', async () => {
      await renderCase(bookedAfterOutage());

      const dialog = openRetryConfirmation();

      expect(dialog).toHaveTextContent('₱147,000.00');
    });

    it('shows the synthetic account "100200300401" and "Simulated disbursement"', async () => {
      await renderCase(bookedAfterOutage());

      const dialog = openRetryConfirmation();

      expect(dialog).toHaveTextContent('synthetic account 100200300401');
      expect(dialog).toHaveTextContent('Simulated disbursement');
    });

    it('says the same key is reused and cannot pay twice', async () => {
      await renderCase(bookedAfterOutage());

      const dialog = openRetryConfirmation();

      expect(dialog).toHaveTextContent(/same key/i);
      expect(dialog).toHaveTextContent(/cannot pay twice/i);
    });

    it('sends nothing until Marco confirms', async () => {
      await renderCase(bookedAfterOutage());

      openRetryConfirmation();

      expect(retryMock).not.toHaveBeenCalled();
      expect(nav.revalidatePath).not.toHaveBeenCalled();
    });

    it('sends the retry with the version he saw (6) and a UUID key once he confirms', async () => {
      retryMock.mockResolvedValue(retryResult());
      await renderCase(bookedAfterOutage());
      const dialog = openRetryConfirmation();

      click(confirmButton(dialog));

      await waitFor(() => expect(retryMock).toHaveBeenCalledTimes(1));
      expect(retryMock).toHaveBeenCalledWith(MARIA_CASE_ID, { version: 6 }, expect.stringMatching(UUID));
    });

    it('asks the page to re-read the case after the retry', async () => {
      retryMock.mockResolvedValue(retryResult());
      await renderCase(bookedAfterOutage());
      click(confirmButton(openRetryConfirmation()));

      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledWith(`/cases/${MARIA_CASE_ID}`));
    });

    it('cancelling sends nothing and closes the confirmation', async () => {
      await renderCase(bookedAfterOutage());
      const dialog = openRetryConfirmation();

      click(within(dialog).getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(retryMock).not.toHaveBeenCalled();
    });

    it('cancelling leaves the case BOOKED with no new attempt and the retry action still available', async () => {
      await renderCase(bookedAfterOutage());
      click(within(openRetryConfirmation()).getByRole('button', { name: 'Cancel' }));

      const panel = panelWith(OUTAGE_STATUS);
      expect(within(panel).getAllByRole('listitem')).toHaveLength(1);
      expect(within(panel).getByRole('button', { name: RETRY_ACTION })).toBeEnabled();
      expect(within(screen.getByRole('heading', { level: 1 }).parentElement as HTMLElement).getByText('Booked')).toBeVisible();
    });
  });

  describe('Scenario: Double-click on the payout retry sends one request', () => {
    it('sends exactly one disbursement retry request when Marco double-clicks the confirm button', async () => {
      const pending = deferred<BookingActionResult>();
      retryMock.mockReturnValue(pending.promise);
      await renderCase(bookedAfterOutage());
      const confirm = confirmButton(openRetryConfirmation());

      click(confirm);
      click(confirm);

      await waitFor(() => expect(retryMock).toHaveBeenCalledTimes(1));
      pending.resolve(retryResult());
      await waitFor(() => expect(nav.revalidatePath).toHaveBeenCalledTimes(1));
      expect(retryMock).toHaveBeenCalledTimes(1);
    });

    it('disables the retry action while the request is pending', async () => {
      const pending = deferred<BookingActionResult>();
      retryMock.mockReturnValue(pending.promise);
      await renderCase(bookedAfterOutage());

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

  describe('Scenario: No retry action for other roles or causes', () => {
    it('shows Ella Reyes (supervisor) no "Retry disbursement" on Maria Santos\'s case after a payout outage', async () => {
      await renderCase(mariaBookedCase([MARIA_OUTAGE()], { actions: NO_CASE_ACTIONS }));

      expect(screen.getByText(OUTAGE_STATUS)).toBeVisible();
      expect(screen.queryByRole('button', { name: RETRY_ACTION })).not.toBeInTheDocument();
    });

    it('shows Marco Bautista no "Retry disbursement" on Joel Reyes\'s case after a payout mismatch', async () => {
      await renderCase(joelBookedAfterMismatch());

      expect(screen.queryByRole('button', { name: RETRY_ACTION })).not.toBeInTheDocument();
    });
  });

  describe('Scenario: Stale page on retry', () => {
    async function confirmOnStalePage() {
      retryMock.mockRejectedValue(
        new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.ConcurrentUpdate, 'The case was changed by another request.'),
      );
      await renderCase(bookedAfterOutage());
      click(confirmButton(openRetryConfirmation()));
      return screen.findByText(REVIEW_MESSAGES.caseChanged);
    }

    it('says the case was changed by someone else', async () => {
      const message = await confirmOnStalePage();

      expect(message).toHaveTextContent('This case was changed by someone else.');
    });

    it('tells Marco to reload the case, with a link to it', async () => {
      const message = await confirmOnStalePage();

      const alert = message.closest('[role="alert"]') as HTMLElement;
      expect(within(alert).getByRole('link', { name: 'Reload' })).toHaveAttribute('href', `/cases/${MARIA_CASE_ID}`);
    });

    it('does not re-read the case or record anything on the page', async () => {
      await confirmOnStalePage();

      expect(nav.revalidatePath).not.toHaveBeenCalled();
      expect(retryMock).toHaveBeenCalledWith(MARIA_CASE_ID, { version: 6 }, expect.stringMatching(UUID));
    });
  });

  describe('Scenario: A retry the API refuses is explained on the page', () => {
    it('shows the API reason when retrying cannot help', async () => {
      const detail = BOOKING_MESSAGES.retryNotAvailable('mismatch');
      retryMock.mockRejectedValue(new ApiProblem(HTTP_STATUS.Conflict, ProblemCode.RetryNotAvailable, detail));
      await renderCase(bookedAfterOutage());
      click(confirmButton(openRetryConfirmation()));

      expect(await screen.findByText(detail)).toBeVisible();
    });

    it('says the payout did not succeed when the retry fails again and the case stays BOOKED', async () => {
      retryMock.mockResolvedValue({ applicationId: MARIA_CASE_ID, status: 'BOOKED', version: 6, outcome: [MARIA_OUTAGE()] });
      await renderCase(bookedAfterOutage());
      click(confirmButton(openRetryConfirmation()));

      expect(await screen.findByText(/did not succeed/i)).toBeVisible();
    });
  });

  describe('Scenario: Panels at phone width', () => {
    // jsdom does no layout, so a real 360 px check belongs to the browser e2e. These check the
    // structure that keeps a 360 px screen from scrolling sideways.
    it('has the loan account details, all 36 schedule lines, the disbursement and the "Records agree" result in the markup', async () => {
      await renderCase(joelDisbursedCase());

      const account = loanAccountPanel();
      expect(account).toHaveTextContent(JOEL_ACCOUNT_NUMBER);
      expect(account).toHaveTextContent('15 Dec 2026');
      const list = within(account).getByRole('list', { name: /repayment schedule, 36 instalments/i });
      expect(within(list).getAllByRole('listitem')).toHaveLength(36);
      expect(disbursementPanel()).toHaveTextContent('₱117,600.00');
      expect(recordsAgreePanel()).toHaveTextContent('Agrees');
    });

    it('shows each schedule line as a card on a phone with its due date, instalment, principal part and interest part', async () => {
      await renderCase(joelDisbursedCase());

      const list = within(loanAccountPanel()).getByRole('list', { name: /repayment schedule/i });
      const last = within(list).getAllByRole('listitem')[35] as HTMLElement;
      expect(last).toHaveTextContent('15 Dec 2029');
      expect(last).toHaveTextContent('₱5,253.45');
      expect(last).toHaveTextContent('₱3,333.45');
      expect(last).toHaveTextContent('₱1,920.00');
      expect(list.className).toContain('md:hidden');
    });

    it('hides the wide schedule table below 768 px', async () => {
      await renderCase(joelDisbursedCase());

      const table = within(loanAccountPanel()).getByRole('table');
      expect(table.className).toMatch(/(^|\s)hidden(\s|$)/);
      expect(table.className).toContain('md:table');
    });

    it('uses no fixed pixel widths and no horizontal scroll container', async () => {
      const { container } = await renderCase(joelDisbursedCase());

      for (const classes of allClasses(container)) {
        expect(classes).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
        expect(classes).not.toMatch(/overflow-x-(auto|scroll)/);
      }
    });

    it('makes "Retry disbursement" full width on a phone', async () => {
      await renderCase(bookedAfterOutage());

      expect(screen.getByRole('button', { name: RETRY_ACTION })).toHaveClass('w-full');
    });

    it('lets the long status message wrap instead of overflowing', async () => {
      await renderCase(bookedAfterOutage());

      expect(screen.getByText(OUTAGE_STATUS).className).toMatch(/break-(words|all)/);
    });

    it('lets the confirmation shrink to the screen and stack its buttons on a phone', async () => {
      await renderCase(bookedAfterOutage());

      const dialog = openRetryConfirmation();

      expect(dialog.className).not.toMatch(/(^|\s)(min-w|w)-\[\d+px\]/);
      expect(within(dialog).getByRole('button', { name: 'Cancel' }).parentElement?.className).toContain('flex-col');
    });
  });

  describe('Scenario: Panels at desktop width', () => {
    it('shows the loan account, the payout attempts, the "Booked, not yet disbursed" message and the "Retry disbursement" action', async () => {
      await renderCase(bookedAfterOutage());

      expect(loanAccountPanel()).toHaveTextContent(MARIA_ACCOUNT_NUMBER);
      expect(within(panelWith(OUTAGE_STATUS)).getAllByRole('listitem')).toHaveLength(1);
      expect(screen.getByText(OUTAGE_STATUS)).toBeVisible();
      expect(screen.getByRole('button', { name: RETRY_ACTION })).toBeEnabled();
    });

    it('shows the schedule as a table with its five columns from 768 px up', async () => {
      await renderCase(bookedAfterOutage());

      const table = within(loanAccountPanel()).getByRole('table');
      expect(table.className).toContain('md:table');
      expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
        'No.',
        'Due date',
        'Instalment',
        'Principal part',
        'Interest part',
      ]);
    });

    it('shows the case page of Joel Reyes with the same panels', async () => {
      await renderCase(joelDisbursedCase());

      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('APP-1002');
      expect(JOEL_CASE_ID).toBe(joelDisbursedCase().id);
      expect(loanAccountPanel()).toBeVisible();
      expect(disbursementPanel()).toBeVisible();
      expect(recordsAgreePanel()).toBeVisible();
    });
  });
});
