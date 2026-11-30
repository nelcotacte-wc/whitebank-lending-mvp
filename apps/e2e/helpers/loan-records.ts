import { expect, type Locator, type Page } from '@playwright/test';
import { escapeRegExp, fact, factLabels, factValues, historyTime, section, SIMULATED_OUTCOME_NOTE } from './case-page';
import { openCaseTab } from './case-tabs';
import { mainArea, panel } from './main-area';
import { expectStatusNotice } from './notices';
import { simulatedNote } from './offer';
import { ella, marco } from './users';

// The loan account, its schedule, the disbursement, "Records agree" and the history at the end of a journey
// (task group 7). The loan account number comes from the check's notice (`expectPaidOutNotice`); the records
// step matches it against the panels and the history. The payout reference is read once from the disbursement
// panel and matched where the history repeats it. Every figure and sentence is passed in by the journey, which
// takes it from the spec: this file holds no figure.

/** The loan account number the simulated core banking creates: "SIM-LA-" and six digits. */
const LOAN_ACCOUNT = 'SIM-LA-\\d{6}';

/** The notice a successful check ends with: "Booked as " + the account number + " and paid out.". */
export const PAID_OUT_NOTICE = new RegExp(`^Booked as ${LOAN_ACCOUNT} and paid out\\.$`);

/**
 * Asserts the status notice "Booked as SIM-LA-nnnnnn and paid out." and returns the account number it names,
 * for the records step to match against the loan account panel and the history.
 */
export async function expectPaidOutNotice(page: Page): Promise<string> {
  const text = await expectStatusNotice(page, PAID_OUT_NOTICE);
  return loanAccountFromNotice(text);
}

/** The account number in a "Booked as … and paid out." notice. Throws when the text has none. */
export function loanAccountFromNotice(notice: string): string {
  const match = new RegExp(`(${LOAN_ACCOUNT})`).exec(notice);
  if (match?.[1] === undefined) {
    throw new Error('The notice names no loan account number.');
  }
  return match[1];
}

// --- The records step ------------------------------------------------------------------------------

const PAYOUT_REFERENCE = /^SIM-DB-\d{6}$/;
const DATE_PATTERN = '\\d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \\d{4}';
const CALENDAR_DATE = new RegExp(`^${DATE_PATTERN}$`);
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
/** The table replaces the cards from this width up (the schedule's own breakpoint). */
const TABLE_MIN_WIDTH = 768;

const SIMULATED_CORE = 'Simulated core banking';
const SIMULATED_DISBURSEMENT = 'Simulated disbursement';

/** What the journey carried from the acceptance and the check to the records step. Both are read from the pages. */
export interface RecordsHandover {
  readonly signatureReference: string;
  readonly loanAccount: string;
}

/** The values the earlier steps left, or an error that names the step that did not run. */
export function requireRecordsHandover(handover: { signatureReference?: string; loanAccount?: string }): RecordsHandover {
  if (handover.signatureReference === undefined) {
    throw new Error('The acceptance did not run, so there is no signature reference to find in the history.');
  }
  if (handover.loanAccount === undefined) {
    throw new Error("The check did not run, so there is no loan account number from its notice to find on the page.");
  }
  return { signatureReference: handover.signatureReference, loanAccount: handover.loanAccount };
}

/** Consecutive schedule lines that share their three amounts, as the page words them, for example "₱8,050.00". */
export interface ScheduleGroup {
  readonly lines: number;
  readonly instalment: string;
  readonly principalPart: string;
  readonly interestPart: string;
}

/**
 * The loan account number the "Loan account" panel shows, read once. Asserts the panel shows exactly one account
 * number, in the "SIM-LA-" and six digits shape. For the journeys that have no notice to take it from (a retry).
 */
export async function readLoanAccount(page: Page): Promise<string> {
  await openCaseTab(page, 'Overview');
  const number = fact(panel(page, 'Loan account'), 'Account number');
  await expect(number).toHaveCount(1);
  const account = number.getByText(new RegExp(`^${LOAN_ACCOUNT}$`));
  await expect(account).toHaveCount(1);
  const text = (await account.innerText()).trim();
  return loanAccountFromNotice(text);
}

/** The loan account panel: the account number from the check's notice, value and maturity dates, and its label. */
export async function expectLoanAccount(page: Page, expected: { readonly accountNumber: string }): Promise<void> {
  await openCaseTab(page, 'Overview');
  const account = panel(page, 'Loan account');
  await expect(account).toBeVisible();
  const number = fact(account, 'Account number');
  await expect(number.getByText(expected.accountNumber, { exact: true })).toHaveCount(1);
  await expect(number.getByText(expected.accountNumber, { exact: true })).toBeVisible();
  await expect(fact(account, 'Value date')).toHaveText(CALENDAR_DATE);
  await expect(fact(account, 'Maturity date')).toHaveText(CALENDAR_DATE);
  await expect(simulatedNote(account, SIMULATED_CORE)).toBeVisible();
}

/** The area "Schedule lines", found inside `main`. It is on the Overview tab. */
export function scheduleLines(page: Page): Locator {
  return mainArea(page).getByRole('region', { name: 'Schedule lines', exact: true });
}

/**
 * Asserts every schedule line inside the area "Schedule lines": table rows from 768 px up, list items below.
 * The lines are counted and read in one assertion each, by their text, so a line below the area's scroll needs
 * no scrolling into view. Each line has its number, a due date and the three amounts, matched in full.
 */
export async function expectSchedule(page: Page, groups: readonly ScheduleGroup[]): Promise<void> {
  await openCaseTab(page, 'Overview');
  const lines = groups.flatMap((group) => Array.from({ length: group.lines }, () => group));
  const numbers = lines.map((_, index) => String(index + 1));
  const region = scheduleLines(page);
  await expect(region).toHaveCount(1);

  const width = page.viewportSize()?.width;
  if (width === undefined) {
    throw new Error('expectSchedule needs a page with a viewport size.');
  }
  if (width >= TABLE_MIN_WIDTH) {
    await expect(region.getByRole('row').filter({ has: page.getByRole('rowheader') })).toHaveCount(lines.length);
    await expect(region.getByRole('rowheader')).toHaveText(numbers);
    await expect(region.getByRole('cell')).toHaveText(
      lines.flatMap((line) => [CALENDAR_DATE, line.instalment, line.principalPart, line.interestPart]),
    );
  } else {
    const items = region.getByRole('listitem');
    await expect(items).toHaveCount(lines.length);
    await expect(items.locator('p')).toHaveText(numbers.map((number) => new RegExp(`^Instalment ${number}, due ${DATE_PATTERN}$`)));
    await expect(factLabels(items)).toHaveText(lines.flatMap(() => ['Instalment', 'Principal part', 'Interest part']));
    await expect(factValues(items)).toHaveText(lines.flatMap((line) => [line.instalment, line.principalPart, line.interestPart]));
  }
}

/** The disbursement the page shows, from the spec. */
export interface ExpectedDisbursement {
  /** For example "₱147,000.00". */
  readonly netAmount: string;
  /** For example "₱3,000.00". */
  readonly processingFeeDeducted: string;
  /** The synthetic destination account, for example "100200300401". */
  readonly destination: string;
}

/**
 * The disbursement panel: a reference "SIM-DB-" and six digits, the net amount, the fee deducted, the destination
 * labelled "Synthetic", the time, and "Simulated" with "Simulated disbursement". Returns the reference, read once,
 * for the history to match.
 */
export async function expectDisbursement(page: Page, expected: ExpectedDisbursement): Promise<string> {
  await openCaseTab(page, 'Overview');
  const disbursement = panel(page, 'Disbursement');
  await expect(disbursement).toBeVisible();
  await expect(simulatedNote(disbursement, SIMULATED_DISBURSEMENT)).toBeVisible();

  const reference = fact(disbursement, 'Reference');
  await expect(reference).toHaveText(PAYOUT_REFERENCE);
  await expect(fact(disbursement, 'Net amount')).toHaveText(expected.netAmount);
  await expect(fact(disbursement, 'Processing fee deducted')).toHaveText(expected.processingFeeDeducted);
  const destination = fact(disbursement, 'Destination account');
  await expect(destination.getByText(expected.destination, { exact: true })).toBeVisible();
  await expect(destination.getByText('Synthetic', { exact: true })).toBeVisible();
  await expect(fact(disbursement, 'Disbursed').locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  return (await reference.innerText()).trim();
}

/** The three comparisons "Records agree" shows, as the console labels them, in its order. */
const RECORDS_AGREE_LABELS = ['Decision or approved terms and the offer', 'Offer and the loan account', 'Payout and the loan account'];

/**
 * "Records agree": three comparisons (decision and offer, offer and loan account, payout and loan account), each
 * labelled in full as the console words it and reading exactly "Agrees".
 */
export async function expectRecordsAgree(page: Page): Promise<void> {
  await openCaseTab(page, 'Overview');
  const agree = panel(page, 'Records agree');
  await expect(agree).toBeVisible();
  await expect(factLabels(agree)).toHaveText(RECORDS_AGREE_LABELS);
  await expect(factValues(agree)).toHaveText(['Agrees', 'Agrees', 'Agrees']);
}

/**
 * The "Decision outcome" banner of a scored case: the label "Automated decision" outside the heading, the
 * heading, the score line and the simulated-results note (aim-28-29-ui-ux-hardening, automated-decision).
 */
export async function expectDecisionBanner(page: Page, expected: { readonly heading: string; readonly scoreLine: string }): Promise<void> {
  await openCaseTab(page, 'Overview');
  const banner = section(page, 'Decision outcome');
  await expect(banner.getByText('Automated decision', { exact: true })).toBeVisible();
  await expect(banner.getByRole('heading', { level: 2 })).toHaveText(expected.heading);
  await expect(banner.getByText(expected.scoreLine, { exact: true })).toBeVisible();
  await expect(banner.getByText(SIMULATED_OUTCOME_NOTE, { exact: true })).toBeVisible();
}

/** What the journey passes for the records step: the loan account from the notice, the lines and the payout. */
export interface LoanRecordsExpectation {
  readonly accountNumber: string;
  readonly schedule: readonly ScheduleGroup[];
  readonly disbursement: ExpectedDisbursement;
}

/**
 * The loan account, every schedule line, the disbursement and "Records agree", in the page's order. Returns the
 * payout reference the disbursement panel shows.
 */
export async function expectLoanRecords(page: Page, expected: LoanRecordsExpectation): Promise<string> {
  await expectLoanAccount(page, { accountNumber: expected.accountNumber });
  await expectSchedule(page, expected.schedule);
  const reference = await expectDisbursement(page, expected.disbursement);
  await expectRecordsAgree(page);
  return reference;
}

// --- History ---------------------------------------------------------------------------------------

/** One history entry as the page renders it. The time varies, so it is only checked to be present. */
export interface HistoryEntry {
  readonly from: string;
  readonly to: string;
  readonly actor: string;
  readonly role: string;
  /** A string matches in full; a pattern is used where the spec names only what the reason carries. */
  readonly reason: string | RegExp;
}

/**
 * Asserts the whole history of the case, newest first, exactly these entries. Each is matched on its parts: the
 * move (the page reads "from → to to": the second "to" is screen-reader text), who, their role, the reason and a
 * time.
 */
export async function expectHistory(page: Page, entries: readonly HistoryEntry[]): Promise<void> {
  await openCaseTab(page, 'History');
  const items = section(page, 'History').getByRole('listitem');
  await expect(items).toHaveCount(entries.length);
  for (const [index, entry] of entries.entries()) {
    const item = items.nth(index);
    const place = `history entry ${String(index + 1)}`;
    await expect(item.getByText(`${entry.from} → to ${entry.to}`, { exact: true }), `${place}: the move`).toBeVisible();
    await expect(item.getByText(entry.actor, { exact: true }), `${place}: who`).toBeVisible();
    await expect(item.getByText(entry.role, { exact: true }), `${place}: role`).toBeVisible();
    await expect(item.getByText(entry.reason, { exact: typeof entry.reason === 'string' }), `${place}: the reason`).toBeVisible();
    await expect(historyTime(item), `${place}: the time`).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  }
}

/** The history entries the booking and payout add, newest first, with the account and reference the panels show. */
export function loanHistoryEntries(expected: {
  readonly netAmount: string;
  readonly processingFee: string;
  /** The last four digits of the synthetic destination, as the spec words the reason, for example "0401". */
  readonly destinationEnding: string;
  readonly loanAccount: string;
  readonly payoutReference: string;
}): HistoryEntry[] {
  return [
    disbursedHistoryEntry(expected, ella),
    {
      from: 'Booking pending check',
      to: 'Booked',
      actor: ella.name,
      role: ella.role,
      reason: `Checked and booked. Loan account ${expected.loanAccount} (${SIMULATED_CORE}).`,
    },
    bookingSubmittedHistoryEntry(expected.destinationEnding),
  ];
}

/** "Booked → Disbursed" by whoever paid out: the supervisor's check, or loan operations' retry. */
export function disbursedHistoryEntry(
  expected: { readonly netAmount: string; readonly processingFee: string; readonly payoutReference: string },
  by: { readonly name: string; readonly role: string },
): HistoryEntry {
  return {
    from: 'Booked',
    to: 'Disbursed',
    actor: by.name,
    role: by.role,
    reason: `Disbursed ${expected.netAmount} net of the ${expected.processingFee} processing fee. Reference ${expected.payoutReference} (${SIMULATED_DISBURSEMENT}).`,
  };
}

/** "Offer accepted → Booking pending check" by Marco Bautista, the maker. `destinationEnding` is for example "0401". */
export function bookingSubmittedHistoryEntry(destinationEnding: string): HistoryEntry {
  return {
    from: 'Offer accepted',
    to: 'Booking pending check',
    actor: marco.name,
    role: marco.role,
    reason: `Booking submitted for check. Payout to synthetic account ending ${destinationEnding}.`,
  };
}

/** "<status> → Offer accepted" by Paolo Tan, whose reason names the exact signature reference the acceptance showed. */
export function acceptanceHistoryEntry(from: string, signatureReference: string): HistoryEntry {
  return {
    from,
    to: 'Offer accepted',
    actor: 'Paolo Tan',
    role: 'Loan officer',
    reason: new RegExp(`${escapeRegExp(signatureReference)}(?![0-9A-Fa-f])`),
  };
}

/** "Submitted → <outcome>" by the automated decision, as part 1 asserts it (the reason names the decision record). */
export function automatedDecisionHistoryEntry(outcome: string): HistoryEntry {
  return {
    from: 'Submitted',
    to: outcome,
    actor: 'System (automated decision)',
    role: 'System',
    reason: new RegExp(`^Automated decision: ${escapeRegExp(outcome)} \\(decision record ${UUID}\\)\\.$`),
  };
}

/** The two creation entries, newest first, as part 1 asserts them (a gap in the specs: the code words them). */
export const CREATION_HISTORY_ENTRIES: readonly HistoryEntry[] = [
  {
    from: 'Draft',
    to: 'Submitted',
    actor: 'Paolo Tan',
    role: 'Loan officer',
    reason: 'Submitted by the loan officer with all three consents recorded.',
  },
  { from: 'New', to: 'Draft', actor: 'Paolo Tan', role: 'Loan officer', reason: 'Application captured by the loan officer.' },
];
