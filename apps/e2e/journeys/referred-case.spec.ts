import { type Page } from '@playwright/test';
import { allocation, type CounterOfferInput, counterOffers, destinations } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { requireCaseUrl, submitApplication } from '../helpers/application';
import { expectCasePage } from '../helpers/case-page';
import { screenshotEvidence } from '../helpers/evidence';
import { expectNoHorizontalScroll } from '../helpers/layout';
import {
  checkBookDisburse,
  expectFits,
  expectMakerSeesNoCheckAction,
  type LoanFlowPlan,
  type LoanHandover,
  prepareOfferAndRecordAcceptance,
  submitBooking,
} from '../helpers/loan-journey';
import { confirmOpenDialog } from '../helpers/offer';
import { expectCaseStatus, watchActionRequests } from '../helpers/main-area';
import { expectNoStatusNoticeAtAll, expectStatusNotice, RECOMMENDED_NOTICE } from '../helpers/notices';
import {
  expectApprovalConfirmation,
  expectApproverActions,
  expectApproverPanel,
  expectConflictMessage,
  expectDecisionLine,
  expectRecommendationConfirmation,
  expectRecommendationForm,
  fillCounterOffer,
  pressApprove,
  pressReload,
  pressSendRecommendation,
} from '../helpers/review';
import {
  acceptanceHistoryEntry,
  automatedDecisionHistoryEntry,
  CREATION_HISTORY_ENTRIES,
  expectDecisionBanner,
  expectHistory,
  expectLoanRecords,
  loanHistoryEntries,
  requireRecordsHandover,
  type ScheduleGroup,
} from '../helpers/loan-records';
import { escapeRegExp } from '../helpers/case-page';
import { type SeededUser, ben, ella, marco, paolo, rina } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

// F2, the referred case end to end (design D2, D3): one serial group per width. Each referred applicant
// can be submitted once per stack, so the referral, the recommendation, the approval and the loan steps
// share one case. Part 1's two referred-case tests are the first step of each group, moved here unchanged
// from outcomes.spec.ts. If a step fails, the later steps are skipped. The phone project skips the desktop
// group and the desktop project skips the phone group, by the tag in the group's title.
//
// Joel Reyes (desktop) is approved by Rina Aquino, with Ben Castro's stale page in the same test. Liza
// Navarro (phone) is approved by Ben Castro, because ₱150,000.00 is within his authority.

/** The step that leaves the case address, for the message when a later step runs without it. */
const SUBMISSION_STEP = 'referred submission';

/** What differs between the two F2 journeys' recommendation step, from the spec. */
interface RecommendationPlan {
  readonly input: CounterOfferInput;
  /** The header's line after the recommendation, "Recommended by …". */
  readonly headerLine: string;
  /** The screenshot name of the step. */
  readonly screenshot: string;
  readonly fitsWithoutSideScroll: boolean;
}

/** Paolo Tan opens the referred case, fills the counter-offer and confirms: the case reads "Recommended". */
async function recommendCounterOffer(page: Page, caseUrl: string, plan: RecommendationPlan): Promise<void> {
  const requests = watchActionRequests(page);
  await page.goto(caseUrl);
  await expectRecommendationForm(page);
  await expectFits(page, plan);

  await fillCounterOffer(page, plan.input);
  await pressSendRecommendation(page);
  await expectRecommendationConfirmation(page);
  await expectFits(page, plan);
  expect(requests.count(), 'action requests sent before the confirmation').toBe(0);

  await confirmOpenDialog(page);
  await expectCaseStatus(page, 'Recommended');
  await expectDecisionLine(page, plan.headerLine);
  await expectStatusNotice(page, RECOMMENDED_NOTICE);
  await expectFits(page, plan);
  await screenshotEvidence(page, plan.screenshot);
}

/**
 * What the records step of F2 expects beyond the plan (browser-journeys, "F2 records at desktop width" and
 * "Records at phone width"): the schedule lines, the last four digits of the destination, and what the
 * recommendation's history entry names (the counter-offer and the reason code).
 */
interface F2Records {
  readonly schedule: readonly ScheduleGroup[];
  readonly destinationEnding: string;
  readonly reasonCode: string;
  /** The person who approved: the history entry's actor. */
  readonly approver: SeededUser;
  /**
   * The approval's history reason, matched in full. No spec words it (credit-approval only names the entry), so it
   * is the console's wording from `approver-decision-reason.ts`: the terms, grade and the authority applied.
   */
  readonly approvalReason: string;
}

/**
 * Ella Reyes opens the DISBURSED case: the loan account (the number from the check's notice), every schedule
 * line, the disbursement and "Records agree", then the nine history entries, newest first, with the account
 * number and payout reference the panels show. The figures come from the plan, which the earlier steps asserted.
 * The spec words the history's approval and recommendation reasons only by what they name, and the system's
 * referral reason like part 1's auto-approval, so those are matched that way.
 */
async function expectF2Records(
  page: Page,
  plan: LoanFlowPlan,
  records: F2Records,
  handover: LoanHandover,
  caseUrl: string,
): Promise<void> {
  const { signatureReference, loanAccount } = requireRecordsHandover(handover);
  await page.goto(caseUrl);
  await expectCaseStatus(page, 'Disbursed');

  const { netProceeds, processingFee, amountAndTerm } = plan.bookingFigures;
  const payoutReference = await expectLoanRecords(page, {
    accountNumber: loanAccount,
    schedule: records.schedule,
    disbursement: { netAmount: netProceeds, processingFeeDeducted: processingFee, destination: plan.destination },
  });
  await expectHistory(page, [
    ...loanHistoryEntries({ netAmount: netProceeds, processingFee, destinationEnding: records.destinationEnding, loanAccount, payoutReference }),
    acceptanceHistoryEntry('Approved', signatureReference),
    { from: 'Recommended', to: 'Approved', actor: records.approver.name, role: records.approver.role, reason: records.approvalReason },
    {
      from: 'Referred for review',
      to: 'Recommended',
      actor: paolo.name,
      role: paolo.role,
      reason: new RegExp(`${escapeRegExp(amountAndTerm)}.*${escapeRegExp(records.reasonCode)}`),
    },
    automatedDecisionHistoryEntry('Referred for review'),
    ...CREATION_HISTORY_ENTRIES,
  ]);
}

const joelRecords: F2Records = {
  schedule: [
    { lines: 35, instalment: '₱5,253.33', principalPart: '₱3,333.33', interestPart: '₱1,920.00' },
    { lines: 1, instalment: '₱5,253.45', principalPart: '₱3,333.45', interestPart: '₱1,920.00' },
  ],
  destinationEnding: '0402',
  reasonCode: 'RVW_AFFORDABILITY',
  approver: rina,
  approvalReason: 'Approved ₱120,000.00 over 36 months, grade C, within authority ₱1,000,000.00 (A, B, C).',
};

const lizaRecords: F2Records = {
  schedule: [{ lines: 24, instalment: '₱8,350.00', principalPart: '₱6,250.00', interestPart: '₱2,100.00' }],
  destinationEnding: '0404',
  reasonCode: 'RVW_INCOME_EVIDENCE',
  approver: ben,
  approvalReason: 'Approved ₱150,000.00 over 24 months, grade B, within authority ₱250,000.00 (A, B, C).',
};

// --- Joel Reyes, desktop -------------------------------------------------------------------------

const joelRecommendation: RecommendationPlan = {
  input: counterOffers.joelReyes,
  headerLine: 'Recommended by Paolo Tan: ₱120,000.00 over 36 months, a counter-offer. An approver decides next.',
  screenshot: '2-02-f2-recommended-joel-reyes',
  fitsWithoutSideScroll: false,
};

/** The F2 approval sentence and the notice for Joel Reyes's counter-offer (spec: credit-approval, browser-journeys). */
const JOEL_APPROVAL = {
  confirmation: 'Approve ₱120,000.00 over 36 months, grade C, 1.6% a month?',
  headerLine: 'Approved by Rina Aquino: ₱120,000.00 over 36 months, a counter-offer.',
  notice: 'Approved ₱120,000.00 over 36 months. The loan officer prepares the offer next.',
} as const;

const joelF2: LoanFlowPlan = {
  applicant: 'Joel Reyes',
  slug: 'joel-reyes',
  destination: destinations.f2Desktop,
  statusBeforeOffer: 'Approved',
  part: 2,
  flow: 'f2',
  acceptanceDifference: 'Differs from the request (₱200,000.00 over 24 months).',
  offer: {
    amount: '₱120,000.00',
    tenor: '36 months',
    instalments: '35 × ₱5,253.33, then ₱5,253.45',
    totalOfPayments: '₱189,120.00',
    processingFee: '₱2,400.00',
    difference: 'Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.',
  },
  acceptanceSentence:
    '₱120,000.00 over 36 months: 35 × ₱5,253.33, then ₱5,253.45. Total of payments ₱189,120.00. Processing fee ₱2,400.00. Simulated e-signature.',
  bookingFigures: {
    amountAndTerm: '₱120,000.00 over 36 months',
    instalments: '35 × ₱5,253.33, then ₱5,253.45',
    processingFee: '₱2,400.00',
    netProceeds: '₱117,600.00',
  },
  submitSentence:
    'Submit booking for Joel Reyes: ₱120,000.00 over 36 months, 35 × ₱5,253.33, then ₱5,253.45. Net proceeds ₱117,600.00 after the ₱2,400.00 processing fee, paid to synthetic account 100200300402. A loan operations supervisor must check it.',
  checkSentence:
    'Book and disburse? Core banking (simulated) opens the loan account for ₱120,000.00 over 36 months, and ₱117,600.00 (net of the ₱2,400.00 processing fee) is paid to synthetic account 100200300402 (Simulated disbursement). Prepared by Marco Bautista.',
  // After the referral (01), the recommendation (02), the approval and its stale page (03 to 06).
  firstStep: 7,
  fitsWithoutSideScroll: false,
};

test.describe.serial('referred case, F2 counter-offer to disbursement at desktop width @desktop-only', () => {
  let caseUrl: string | undefined;
  const handover: LoanHandover = {};

  test('each outcome at desktop width: Joel Reyes is referred for review with two reasons @desktop-only', async ({ as }) => {
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, allocation.referred.desktop));

    await expectCasePage(page, {
      applicant: 'Joel Reyes',
      request: '₱200,000.00 over 24 months',
      declaredIncome: '₱40,000.00',
      verifiedIncome: '₱40,000.00',
      banner: 'Referred for review',
      scoreLine: 'Score 612, grade C',
      reasons: ['Thin credit bureau file: 1 trade line.', 'Score 612 is in the referral band (600–699).'],
    });
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '2-01-f2-referred-joel-reyes');
  });

  test('F2 counter-offer recommended at desktop width', async ({ as }) => {
    const { page } = await as(paolo);
    await recommendCounterOffer(page, requireCaseUrl(caseUrl, SUBMISSION_STEP), joelRecommendation);
  });

  // One test for two scenarios (design D3): Ben Castro's page has to stay open while Rina Aquino approves,
  // and Playwright closes a test's contexts when the test ends.
  test('F2 approved within authority at desktop width, and Second approver confirms from a stale page', async ({ as }) => {
    const url = requireCaseUrl(caseUrl, SUBMISSION_STEP);

    // 1. Ben Castro opens the case in his own context: "Approve" is available because the case is within his authority.
    const { page: bensPage } = await as(ben);
    await bensPage.goto(url);
    await expectCaseStatus(bensPage, 'Recommended');
    await expectApproverActions(bensPage, { approve: true, decline: true, returnToOfficer: true });

    // 2. Rina Aquino opens it in hers and approves it within her authority.
    const { page: rinasPage } = await as(rina);
    const rinasRequests = watchActionRequests(rinasPage);
    await rinasPage.goto(url);
    await expectCaseStatus(rinasPage, 'Recommended');
    await expectApproverPanel(rinasPage, {
      authority: 'Your authority: up to ₱1,000,000.00 for grades A, B, C',
      withinAuthority: 'This case is within your authority',
      differs: 'Differs from the automated recommendation (₱160,000.00 over 24 months)',
      reason: "Affordability: a lower instalment fits the applicant's income.",
      note: counterOffers.joelReyes.note,
    });
    await expectApproverActions(rinasPage, { approve: true, decline: true, returnToOfficer: true });
    await screenshotEvidence(rinasPage, '2-03-f2-approver-within-authority-joel-reyes');

    await pressApprove(rinasPage);
    await expectApprovalConfirmation(rinasPage, JOEL_APPROVAL.confirmation);
    expect(rinasRequests.count(), 'action requests sent before the confirmation').toBe(0);

    await confirmOpenDialog(rinasPage);
    await expectCaseStatus(rinasPage, 'Approved');
    await expectDecisionLine(rinasPage, JOEL_APPROVAL.headerLine);
    await expectStatusNotice(rinasPage, JOEL_APPROVAL.notice);
    await screenshotEvidence(rinasPage, '2-04-f2-approved-joel-reyes');

    // 3. Ben Castro presses "Approve" on his open, now stale, page and confirms.
    const bensRequests = watchActionRequests(bensPage);
    await pressApprove(bensPage);
    await expectApprovalConfirmation(bensPage, JOEL_APPROVAL.confirmation);
    expect(bensRequests.count(), 'action requests sent before the confirmation').toBe(0);

    await confirmOpenDialog(bensPage);
    await expectConflictMessage(bensPage);
    await expectNoStatusNoticeAtAll(bensPage);
    await screenshotEvidence(bensPage, '2-05-f2-stale-page-conflict-joel-reyes');

    // 4. "Reload" shows Rina Aquino's approval.
    await pressReload(bensPage);
    await expectCaseStatus(bensPage, 'Approved');
    await expectDecisionLine(bensPage, JOEL_APPROVAL.headerLine);
    await expectNoStatusNoticeAtAll(bensPage);
    await screenshotEvidence(bensPage, '2-06-f2-reloaded-approved-joel-reyes');
  });

  test('F2 offer, acceptance, booking and check at desktop width', async ({ as }) => {
    const url = requireCaseUrl(caseUrl, SUBMISSION_STEP);

    const { page: officer } = await as(paolo);
    await prepareOfferAndRecordAcceptance(officer, joelF2, url, handover);

    const { page: operations } = await as(marco);
    await submitBooking(operations, joelF2, url, handover);
    // The maker's line after submitting, on the page the submit left him on.
    await expectMakerSeesNoCheckAction(operations, joelF2);

    const { page: supervisor } = await as(ella);
    await checkBookDisburse(supervisor, joelF2, url, handover);
  });

  test('F2 records at desktop width', async ({ as }) => {
    const { page } = await as(ella);
    await expectF2Records(page, joelF2, joelRecords, handover, requireCaseUrl(caseUrl, SUBMISSION_STEP));
    await expectDecisionBanner(page, { heading: 'Referred for review', scoreLine: 'Score 612, grade C' });
    await expectDecisionLine(page, JOEL_APPROVAL.headerLine);
    await screenshotEvidence(page, '4-02-records-case-page-joel-reyes');
  });
});

// --- Liza Navarro, phone -------------------------------------------------------------------------

const lizaRecommendation: RecommendationPlan = {
  input: counterOffers.lizaNavarro,
  headerLine: 'Recommended by Paolo Tan: ₱150,000.00 over 24 months, a counter-offer. An approver decides next.',
  screenshot: '2-02-f2-recommended-liza-navarro',
  fitsWithoutSideScroll: true,
};

/**
 * Ben Castro's approval of Liza Navarro's counter-offer (spec: browser-journeys, "F2 at phone width"). The
 * spec words the notice once, for Joel Reyes's approval; Liza's reads the same with her figures.
 */
const LIZA_APPROVAL = {
  confirmation: 'Approve ₱150,000.00 over 24 months, grade B, 1.4% a month?',
  headerLine: 'Approved by Ben Castro: ₱150,000.00 over 24 months, a counter-offer.',
  notice: 'Approved ₱150,000.00 over 24 months. The loan officer prepares the offer next.',
} as const;

const lizaF2: LoanFlowPlan = {
  applicant: 'Liza Navarro',
  slug: 'liza-navarro',
  destination: destinations.f2Phone,
  statusBeforeOffer: 'Approved',
  part: 2,
  flow: 'f2',
  acceptanceDifference: 'Differs from the request (₱180,000.00 over 24 months).',
  offer: {
    amount: '₱150,000.00',
    tenor: '24 months',
    instalments: '24 × ₱8,350.00',
    totalOfPayments: '₱200,400.00',
    processingFee: '₱3,000.00',
    difference: 'Offer differs from the request (₱180,000.00 over 24 months): approved as a counter-offer.',
  },
  acceptanceSentence:
    '₱150,000.00 over 24 months: 24 × ₱8,350.00. Total of payments ₱200,400.00. Processing fee ₱3,000.00. Simulated e-signature.',
  bookingFigures: {
    amountAndTerm: '₱150,000.00 over 24 months',
    instalments: '24 × ₱8,350.00',
    processingFee: '₱3,000.00',
    netProceeds: '₱147,000.00',
  },
  submitSentence:
    'Submit booking for Liza Navarro: ₱150,000.00 over 24 months, 24 × ₱8,350.00. Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee, paid to synthetic account 100200300404. A loan operations supervisor must check it.',
  checkSentence:
    'Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300404 (Simulated disbursement). Prepared by Marco Bautista.',
  // After the referral (01), the recommendation (02), the approver's panel (03) and the approval (04).
  firstStep: 5,
  fitsWithoutSideScroll: true,
};

test.describe.serial('referred case, F2 counter-offer to disbursement at phone width @phone-only', () => {
  let caseUrl: string | undefined;
  const handover: LoanHandover = {};

  test('each outcome at phone width: Liza Navarro is referred for review for an income difference @phone-only', async ({ as }) => {
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, allocation.referred.phone));

    await expectCasePage(page, {
      applicant: 'Liza Navarro',
      request: '₱180,000.00 over 24 months',
      declaredIncome: '₱60,000.00',
      verifiedIncome: '₱50,000.00',
      banner: 'Referred for review',
      scoreLine: 'Score 732, grade B',
      reasons: [/^Declared income ₱60,000\.00 differs from verified income ₱50,000\.00/],
    });
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '2-01-f2-referred-liza-navarro');
  });

  test('F2 at phone width: Paolo Tan recommends a counter-offer', async ({ as }) => {
    const { page } = await as(paolo);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await recommendCounterOffer(page, requireCaseUrl(caseUrl, SUBMISSION_STEP), lizaRecommendation);
  });

  test('F2 at phone width: Ben Castro approves within his authority', async ({ as }) => {
    const { page } = await as(ben);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    const requests = watchActionRequests(page);
    await page.goto(requireCaseUrl(caseUrl, SUBMISSION_STEP));
    await expectCaseStatus(page, 'Recommended');
    await expectApproverPanel(page, {
      authority: 'Your authority: up to ₱250,000.00 for grades A, B, C',
      withinAuthority: 'This case is within your authority',
      differs: 'Differs from the automated recommendation (₱180,000.00 over 24 months)',
      reason: 'Income evidence: the verified income does not support the terms.',
      note: counterOffers.lizaNavarro.note,
    });
    await expectApproverActions(page, { approve: true, decline: true, returnToOfficer: true });
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '2-03-f2-approver-within-authority-liza-navarro');

    await pressApprove(page);
    await expectApprovalConfirmation(page, LIZA_APPROVAL.confirmation);
    await expectNoHorizontalScroll(page);
    expect(requests.count(), 'action requests sent before the confirmation').toBe(0);

    await confirmOpenDialog(page);
    await expectCaseStatus(page, 'Approved');
    await expectDecisionLine(page, LIZA_APPROVAL.headerLine);
    await expectStatusNotice(page, LIZA_APPROVAL.notice);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '2-04-f2-approved-liza-navarro');
  });

  test('F2 at phone width: Paolo Tan prepares the offer and records the acceptance', async ({ as }) => {
    const { page } = await as(paolo);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await prepareOfferAndRecordAcceptance(page, lizaF2, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('F2 at phone width: Marco Bautista submits the booking and sees no check action', async ({ as }) => {
    const { page } = await as(marco);
    await submitBooking(page, lizaF2, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
    // The maker's line after submitting, on the page the submit left him on.
    await expectMakerSeesNoCheckAction(page, lizaF2);
  });

  test('F2 at phone width: Ella Reyes checks, books and disburses', async ({ as }) => {
    const { page } = await as(ella);
    await checkBookDisburse(page, lizaF2, requireCaseUrl(caseUrl, SUBMISSION_STEP), handover);
  });

  test('Records at phone width: Liza Navarro, the loan account, the payout and the history', async ({ as }) => {
    const { page } = await as(ella);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await expectF2Records(page, lizaF2, lizaRecords, handover, requireCaseUrl(caseUrl, SUBMISSION_STEP));
    // "F2 at phone width": the disbursed case's header still shows Ben Castro's approval.
    await expectDecisionLine(page, LIZA_APPROVAL.headerLine);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '4-02-records-case-page-liza-navarro');
  });
});
