import { type Page } from '@playwright/test';
import { allocation, type ApplicantInput, destinations } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { requireCaseUrl, submitApplication } from '../helpers/application';
import { expectCasePage, historyTime, section, type ExpectedCase } from '../helpers/case-page';
import { CASE_TABS, type CaseTab, expectTabBarReachable, openCaseTab } from '../helpers/case-tabs';
import { expectDecisionRecord, recordFact, runReplayCheckAndExpectMatch } from '../helpers/decision-record';
import { screenshotEvidence } from '../helpers/evidence';
import { expectEachOnScreen, expectNoHorizontalScroll } from '../helpers/layout';
import {
  checkBookDisburse,
  expectMakerSeesNoCheckAction,
  type LoanFlowPlan,
  type LoanHandover,
  prepareOfferAndRecordAcceptance,
  submitBooking,
} from '../helpers/loan-journey';
import {
  acceptanceHistoryEntry,
  automatedDecisionHistoryEntry,
  CREATION_HISTORY_ENTRIES,
  expectHistory,
  expectLoanRecords,
  loanHistoryEntries,
  requireRecordsHandover,
  type ScheduleGroup,
} from '../helpers/loan-records';
import { expectCaseStatus } from '../helpers/main-area';
import { ella, marco, paolo } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

// One serial group per width (design D6). Each scored applicant can be submitted once per stack,
// so the auto-approved submission, the decision record and the replay share one case. If the
// submission fails, the later steps are skipped. The phone project skips the desktop group and
// the desktop project skips the phone group, by the tag in the group's title.
//
// Later slices continue these groups (offer and acceptance for F1) instead of submitting again.

interface ScoredCase {
  readonly input: ApplicantInput;
  readonly expected: ExpectedCase;
  /** The score breakdown's total, from the spec's outcome table. */
  readonly totalScore: string;
}

const maria: ScoredCase = {
  input: allocation.autoApproved.desktop,
  totalScore: '742',
  expected: {
    applicant: 'Maria Santos',
    request: '₱150,000.00 over 24 months',
    declaredIncome: '₱85,000.00',
    verifiedIncome: '₱85,000.00',
    banner: 'Auto-approved',
    scoreLine: 'Score 742, grade A',
    reasons: [],
  },
};

const rafael: ScoredCase = {
  input: allocation.autoApproved.phone,
  totalScore: '722',
  expected: {
    applicant: 'Rafael Gomez',
    request: '₱250,000.00 over 36 months',
    declaredIncome: '₱120,000.00',
    verifiedIncome: '₱120,000.00',
    banner: 'Auto-approved',
    scoreLine: 'Score 722, grade B',
    reasons: [],
  },
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/**
 * The history of a case the automated decision approved, newest first. Each entry is matched
 * on its full rendered parts: the move (the page reads "from → to"), who, their role and the
 * reason. The time varies, so it is only checked to be present.
 *
 * The three entries:
 *   1. "Submitted → Auto-approved" by "System (automated decision)", role "System"
 *   2. "Draft → Submitted" by "Paolo Tan", role "Loan officer"
 *   3. "New → Draft" by "Paolo Tan", role "Loan officer"
 */
async function expectHistoryOfAnAutoApprovedCase(page: Page): Promise<void> {
  const entries = [
    {
      move: 'Submitted → to Auto-approved',
      actor: 'System (automated decision)',
      role: 'System',
      reason: new RegExp(`^Automated decision: Auto-approved \\(decision record ${UUID}\\)\\.$`),
    },
    {
      move: 'Draft → to Submitted',
      actor: 'Paolo Tan',
      role: 'Loan officer',
      reason: 'Submitted by the loan officer with all three consents recorded.',
    },
    {
      move: 'New → to Draft',
      actor: 'Paolo Tan',
      role: 'Loan officer',
      reason: 'Application captured by the loan officer.',
    },
  ];
  await openCaseTab(page, 'History');
  const items = section(page, 'History').getByRole('listitem');
  await expect(items).toHaveCount(entries.length);
  for (const [index, entry] of entries.entries()) {
    const item = items.nth(index);
    // "to" is screen-reader text between the two statuses, so it is part of the rendered move.
    await expect(item.getByText(entry.move, { exact: true })).toBeVisible();
    await expect(item.getByText(entry.actor, { exact: true })).toBeVisible();
    await expect(item.getByText(entry.role, { exact: true })).toBeVisible();
    await expect(item.getByText(entry.reason, { exact: typeof entry.reason === 'string' })).toBeVisible();
    await expect(historyTime(item)).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  }
}

/** The step that leaves the case address, for the message when a later step runs without it. */
const SUBMISSION_STEP = 'auto-approved submission';

/**
 * What F1 carries from the automated decision to disbursement at one width (spec: browser-journeys,
 * "F1 offer and acceptance at desktop width", "F1 at phone width", and the offer, booking and check sentences
 * of loan-offer and loan-booking). Every figure is the spec's. The phone's confirmation sentences use the
 * desktop sentences' wording with the phone figures: the spec words them once. The steps that use a plan are
 * in helpers/loan-journey.ts, shared with F2.
 */
const mariaF1: LoanFlowPlan = {
  applicant: 'Maria Santos',
  slug: 'maria-santos',
  destination: destinations.f1Desktop,
  statusBeforeOffer: 'Auto-approved',
  part: 1,
  flow: 'f1',
  acceptanceDifference: null,
  offer: {
    amount: '₱150,000.00',
    tenor: '24 months',
    instalments: '24 × ₱8,050.00',
    totalOfPayments: '₱193,200.00',
    processingFee: '₱3,000.00',
    difference: null,
  },
  acceptanceSentence:
    '₱150,000.00 over 24 months: 24 × ₱8,050.00. Total of payments ₱193,200.00. Processing fee ₱3,000.00. Simulated e-signature.',
  bookingFigures: {
    amountAndTerm: '₱150,000.00 over 24 months',
    instalments: '24 × ₱8,050.00',
    processingFee: '₱3,000.00',
    netProceeds: '₱147,000.00',
  },
  submitSentence:
    'Submit booking for Maria Santos: ₱150,000.00 over 24 months, 24 × ₱8,050.00. Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee, paid to synthetic account 100200300401. A loan operations supervisor must check it.',
  checkSentence:
    'Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300401 (Simulated disbursement). Prepared by Marco Bautista.',
  firstStep: 4,
  fitsWithoutSideScroll: false,
};

const rafaelF1: LoanFlowPlan = {
  applicant: 'Rafael Gomez',
  slug: 'rafael-gomez',
  destination: destinations.f1Phone,
  statusBeforeOffer: 'Auto-approved',
  part: 1,
  flow: 'f1',
  acceptanceDifference: null,
  offer: {
    amount: '₱250,000.00',
    tenor: '36 months',
    instalments: '35 × ₱10,444.44, then ₱10,444.60',
    totalOfPayments: '₱376,000.00',
    processingFee: '₱5,000.00',
    difference: null,
  },
  acceptanceSentence:
    '₱250,000.00 over 36 months: 35 × ₱10,444.44, then ₱10,444.60. Total of payments ₱376,000.00. Processing fee ₱5,000.00. Simulated e-signature.',
  bookingFigures: {
    amountAndTerm: '₱250,000.00 over 36 months',
    instalments: '35 × ₱10,444.44, then ₱10,444.60',
    processingFee: '₱5,000.00',
    netProceeds: '₱245,000.00',
  },
  submitSentence:
    'Submit booking for Rafael Gomez: ₱250,000.00 over 36 months, 35 × ₱10,444.44, then ₱10,444.60. Net proceeds ₱245,000.00 after the ₱5,000.00 processing fee, paid to synthetic account 100200300403. A loan operations supervisor must check it.',
  checkSentence:
    'Book and disburse? Core banking (simulated) opens the loan account for ₱250,000.00 over 36 months, and ₱245,000.00 (net of the ₱5,000.00 processing fee) is paid to synthetic account 100200300403 (Simulated disbursement). Prepared by Marco Bautista.',
  firstStep: 5,
  fitsWithoutSideScroll: true,
};

/**
 * What the records step of F1 expects beyond the plan: the schedule lines and the last four digits of the
 * destination, as browser-journeys words them ("F1 records at desktop width", "Records at phone width").
 */
interface F1Records {
  readonly schedule: readonly ScheduleGroup[];
  readonly destinationEnding: string;
}

const mariaRecords: F1Records = {
  schedule: [{ lines: 24, instalment: '₱8,050.00', principalPart: '₱6,250.00', interestPart: '₱1,800.00' }],
  destinationEnding: '0401',
};

const rafaelRecords: F1Records = {
  schedule: [
    { lines: 35, instalment: '₱10,444.44', principalPart: '₱6,944.44', interestPart: '₱3,500.00' },
    { lines: 1, instalment: '₱10,444.60', principalPart: '₱6,944.60', interestPart: '₱3,500.00' },
  ],
  destinationEnding: '0403',
};

/**
 * Ella Reyes opens the DISBURSED case: the loan account (the number from the check's notice), every schedule
 * line, the disbursement and "Records agree", then the whole history, newest first, with the account number and
 * the payout reference the panels show. The figures come from the plan, which the earlier steps asserted.
 */
async function expectF1Records(
  page: Page,
  plan: LoanFlowPlan,
  records: F1Records,
  handover: LoanHandover,
  caseUrl: string,
): Promise<void> {
  const { signatureReference, loanAccount } = requireRecordsHandover(handover);
  await page.goto(caseUrl);
  await expectCaseStatus(page, 'Disbursed');

  const { netProceeds, processingFee } = plan.bookingFigures;
  const payoutReference = await expectLoanRecords(page, {
    accountNumber: loanAccount,
    schedule: records.schedule,
    disbursement: { netAmount: netProceeds, processingFeeDeducted: processingFee, destination: plan.destination },
  });
  await expectHistory(page, [
    ...loanHistoryEntries({ netAmount: netProceeds, processingFee, destinationEnding: records.destinationEnding, loanAccount, payoutReference }),
    acceptanceHistoryEntry('Auto-approved', signatureReference),
    automatedDecisionHistoryEntry('Auto-approved'),
    ...CREATION_HISTORY_ENTRIES,
  ]);
}

test.describe.serial('auto-approved case, decision record and replay at desktop width @desktop-only', () => {
  let caseUrl: string | undefined;
  const handover: LoanHandover = {};

  test('each outcome at desktop width: Maria Santos is auto-approved with no reasons', async ({ as }) => {
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, maria.input));

    await expectCasePage(page, maria.expected);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '1-01-f1-auto-approved-maria-santos');
  });

  test('decision record with simulated labels', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));

    await expectDecisionRecord(page, { totalScore: maria.totalScore });
    await openCaseTab(page, 'Decision');
    await screenshotEvidence(page, '1-02-f1-decision-record-maria-santos');
  });

  test('replay check matches', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));

    await runReplayCheckAndExpectMatch(page);
    await screenshotEvidence(page, '1-03-f1-replay-matches-maria-santos');
  });

  test('F1 offer and acceptance at desktop width', async ({ as }) => {
    const { page } = await as(paolo);
    await prepareOfferAndRecordAcceptance(page, mariaF1, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('F1 booking submitted at desktop width', async ({ as }) => {
    const { page } = await as(marco);
    await submitBooking(page, mariaF1, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('The maker sees no check action', async ({ as }) => {
    const { page } = await as(marco);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));
    await expectMakerSeesNoCheckAction(page, mariaF1);
  });

  test('F1 checked, booked and disbursed at desktop width', async ({ as }) => {
    const { page } = await as(ella);
    await checkBookDisburse(page, mariaF1, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('F1 records at desktop width', async ({ as }) => {
    const { page } = await as(ella);
    await expectF1Records(page, mariaF1, mariaRecords, handover, requireCaseUrl(caseUrl, SUBMISSION_STEP));
    await expectDecisionRecord(page, { totalScore: maria.totalScore });
    await screenshotEvidence(page, '4-01-records-case-page-maria-santos');
  });
});

test.describe.serial('auto-approved case, decision record and replay at phone width @phone-only', () => {
  let caseUrl: string | undefined;
  const handover: LoanHandover = {};

  test('each outcome at phone width: Rafael Gomez is auto-approved with no reasons', async ({ as }) => {
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, rafael.input));

    await expectCasePage(page, rafael.expected);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '1-01-f1-auto-approved-rafael-gomez');
  });

  test('decision record with simulated labels', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));

    await expectDecisionRecord(page, { totalScore: rafael.totalScore });
    await openCaseTab(page, 'Decision');
    await screenshotEvidence(page, '1-02-f1-decision-record-rafael-gomez');
  });

  test('replay check matches', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));

    await runReplayCheckAndExpectMatch(page);
    await screenshotEvidence(page, '1-03-f1-replay-matches-rafael-gomez');
  });

  test('decision record at phone width reads without sideways scrolling', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);

    // The outcome, the amounts, the reasons, the decision record and the history are all on screen.
    await expectCasePage(page, rafael.expected);
    await openCaseTab(page, 'Decision record');
    await expect(recordFact(page, 'Amount')).toHaveText(rafael.expected.request);
    await expectDecisionRecord(page, { totalScore: rafael.totalScore });
    await expectHistoryOfAnAutoApprovedCase(page);

    // Each tab is reachable from the tab bar, holds its sections on screen, and the page never scrolls sideways.
    await expectTabBarReachable(page);
    const sectionsByTab: Record<CaseTab, readonly string[]> = {
      Overview: ['Decision outcome', 'Request and income'],
      Decision: ['Decision summary'],
      'Decision record': ['Decision record'],
      History: ['History'],
    };
    for (const tab of CASE_TABS) {
      await openCaseTab(page, tab);
      await expectEachOnScreen(sectionsByTab[tab].map((name) => section(page, name)));
      await expectNoHorizontalScroll(page);
    }
    await screenshotEvidence(page, '1-04-f1-decision-record-phone-rafael-gomez');
  });

  test('F1 at phone width: Paolo Tan prepares the offer and records the acceptance', async ({ as }) => {
    const { page } = await as(paolo);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await prepareOfferAndRecordAcceptance(page, rafaelF1, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('F1 at phone width: Marco Bautista submits the booking and sees no check action', async ({ as }) => {
    const { page } = await as(marco);
    await submitBooking(page, rafaelF1, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
    // The maker's line after submitting, on the page the submit left him on.
    await expectMakerSeesNoCheckAction(page, rafaelF1);
  });

  test('F1 at phone width: Ella Reyes checks, books and disburses', async ({ as }) => {
    const { page } = await as(ella);
    await checkBookDisburse(page, rafaelF1, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('Records at phone width: Rafael Gomez, the loan account, the payout and the history', async ({ as }) => {
    const { page } = await as(ella);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await expectF1Records(page, rafaelF1, rafaelRecords, handover, requireCaseUrl(caseUrl, SUBMISSION_STEP));
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '4-01-records-case-page-rafael-gomez');
  });
});
