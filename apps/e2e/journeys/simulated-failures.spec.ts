import { allocation, destinations } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { requireCaseUrl, requireEarlierStep, submitApplication } from '../helpers/application';
import {
  expectBookingFailed,
  expectBookingFailedNotice,
  expectHistoryAfterRetry,
  expectListedAsBookingFailed,
  expectNoBookingActions,
  expectNoRetryBooking,
  expectNotInBookingExceptions,
  openBookingExceptions,
  openExceptionLink,
  pressRetryBooking,
} from '../helpers/booking-failure';
import { afterHeading, decisionSummary, expectCasePage, type ExpectedCase } from '../helpers/case-page';
import { openCaseTab } from '../helpers/case-tabs';
import { expectApplicantState } from '../helpers/cases';
import { screenshotEvidence } from '../helpers/evidence';
import { expectEachOnScreen, expectNoHorizontalScroll } from '../helpers/layout';
import {
  checkBooking,
  type LoanFlowSteps,
  type LoanHandover,
  prepareOfferAndRecordAcceptance,
  submitBooking,
} from '../helpers/loan-journey';
import { expectDisbursement, expectLoanAccount, expectRecordsAgree, readLoanAccount } from '../helpers/loan-records';
import { expectCaseStatus, mainButton } from '../helpers/main-area';
import { confirmOpenDialog } from '../helpers/offer';
import {
  ALL_SERVICES,
  applyButton,
  coreBanking,
  creditBureau,
  expectAllNormal,
  expectMode,
  expectNoWarning,
  expectWarningNames,
  modeControl,
  openSimulatedServices,
  recentChanges,
  resetAllToNormal,
  restoreNormalIfStepFails,
  serviceCard,
  setMode,
} from '../helpers/simulation';
import { ella, leo, marco, paolo } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

// Journey C, failure and safe retry through the simulation controls (AIM-10 part 2, design D2 and D4). Fault
// modes apply to the whole stack, so these journeys run at desktop width only, in one serial group: if a step
// fails, the later steps are skipped, and the group's `afterAll` sets every service back to "Normal" whether the
// group passed or failed. Each mode switch also runs inside `restoreNormalIfStepFails`: if the step throws, the
// service is restored and the step's own error is rethrown (a failed restore is annotated, never masks the error).
// The one deliberate carry-over is core banking after "Timeout after commit": it must stay switched after the test
// that switches it, because the Booking exceptions step that follows and the retry step (which switches it back to
// Normal) belong to the same failure. So the switching test restores it only when one of its own steps fails.
// The group makes four mode changes (core banking twice, the credit bureau twice), under the 10 per minute an
// administrator may make.
//
// Maria Santos's second case is the booking timeout and its retry, her third is the bureau outage. Both continue
// F1 (scored-case.spec.ts), which disbursed her first case, so each starts by checking her cases on the case
// list and stops with a message naming the journey that did not finish if they are not as expected.
//
// The phone group only reads the simulated services page: no mode is switched at 360 px.

/**
 * The confirmations of the two switches. The specs say what each confirmation says (simulated-service-modes and
 * the browser-journeys scenarios); the sentences are the console's rendering of it, matched in full.
 */
const BUREAU_OUTAGE_CONFIRMATION =
  'Calls to the simulated credit bureau will fail at once until you switch it back. New applications will be referred.';
const TIMEOUT_AFTER_COMMIT_CONFIRMATION =
  'The simulated core will store each booking but give no answer. A retry with the same key is safe.';

/** The message and history reason a core timeout after commit leaves (loan-booking, "Core banking commits and then times out"). */
const TIMEOUT_MESSAGE =
  'Booking not confirmed by core banking (simulated): it did not answer in time. The outcome is unknown. Retrying with the same key is safe and cannot create a second account.';
const TIMEOUT_HISTORY_REASON =
  'Core banking (simulated) did not answer in time (timeout); the outcome is unknown. A retry with the same key is safe.';
/** The retry confirmation: the booking is retried with the same key and cannot create a second account. */
const RETRY_CONFIRMATION =
  'The booking is retried with the same key as the check. Core banking (simulated) cannot create a second account for this application.';

const BUREAU_REFERRAL_REASON = 'Credit bureau unavailable (simulated outage): routed to manual review.';

const mariaAgain = allocation.autoApprovedAgain.desktop;
const mariaOutage = allocation.bureauOutage.desktop;

/** What Maria Santos's second case shows once it is submitted: the same request and income as F1, auto-approved. */
const mariaSecondCase: ExpectedCase = {
  applicant: 'Maria Santos',
  request: '₱150,000.00 over 24 months',
  declaredIncome: '₱85,000.00',
  verifiedIncome: '₱85,000.00',
  banner: 'Auto-approved',
  scoreLine: 'Score 742, grade A',
  reasons: [],
};

const mariaOutageCase: ExpectedCase = {
  applicant: 'Maria Santos',
  request: '₱150,000.00 over 24 months',
  declaredIncome: '₱85,000.00',
  verifiedIncome: '₱85,000.00',
  banner: 'Referred for review',
  scoreLine: 'Not scored',
  reasons: [BUREAU_REFERRAL_REASON],
};

/**
 * Her second case's figures, from the loan-offer and loan-booking specs (the same 24-month loan as F1), paid to
 * 100200300405. It has no screenshot names (`LoanFlowSteps`, not `LoanFlowPlan`): the shared loan steps take no
 * key-step screenshot for it, so this journey writes only part 3 names.
 */
const mariaRetryPlan: LoanFlowSteps = {
  applicant: 'Maria Santos',
  destination: destinations.retryDesktop,
  statusBeforeOffer: 'Auto-approved',
  acceptanceDifference: null,
  fitsWithoutSideScroll: false,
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
    'Submit booking for Maria Santos: ₱150,000.00 over 24 months, 24 × ₱8,050.00. Net proceeds ₱147,000.00 after the ₱3,000.00 processing fee, paid to synthetic account 100200300405. A loan operations supervisor must check it.',
  checkSentence:
    'Book and disburse? Core banking (simulated) opens the loan account for ₱150,000.00 over 24 months, and ₱147,000.00 (net of the ₱3,000.00 processing fee) is paid to synthetic account 100200300405 (Simulated disbursement). Prepared by Marco Bautista.',
};

const RETRY_PART = 'the booking timeout journey above (simulated-failures.spec.ts)';
const F1_PART = 'F1 (scored-case.spec.ts)';

const SUBMITTED_STEP = "submission of Maria Santos's second case";

function requireCase(caseUrl: string | undefined, reference: string | undefined): { readonly caseUrl: string; readonly reference: string } {
  return {
    caseUrl: requireCaseUrl(caseUrl, SUBMITTED_STEP),
    reference: requireEarlierStep(reference, 'case reference', SUBMITTED_STEP),
  };
}

test.describe.serial('failure journeys at desktop width @desktop-only', () => {
  let caseUrl: string | undefined;
  let reference: string | undefined;
  let loanAccount: string | undefined;
  const handover: LoanHandover = {};

  // Whether the group passed or failed, no service is left in a fault mode (browser-journeys, "A failure journey
  // leaves every service normal"). The reset asserts every service reads "Normal" afterwards.
  test.afterAll(async ({ browser }) => {
    await resetAllToNormal(browser);
  });

  test('Admin console on a fresh e2e stack', async ({ as }) => {
    const { page } = await as(leo);

    await openSimulatedServices(page);

    await expectAllNormal(page);
    await expectNoHorizontalScroll(page);
  });

  test("Booking timeout after commit, then a safe retry: Paolo Tan submits Maria Santos's second case, prepares the offer and records the acceptance", async ({ as }) => {
    const { page } = await as(paolo);
    await expectApplicantState(page, mariaAgain.applicant, ['Disbursed'], F1_PART);

    ({ caseUrl, reference } = await submitApplication(page, mariaAgain));

    await expectCasePage(page, mariaSecondCase);
    await prepareOfferAndRecordAcceptance(page, mariaRetryPlan, requireCase(caseUrl, reference).caseUrl, handover);
  });

  test('Booking timeout after commit, then a safe retry: Marco Bautista submits the booking to 100200300405', async ({ as }) => {
    const { page } = await as(marco);
    await submitBooking(page, mariaRetryPlan, requireCase(caseUrl, reference).caseUrl, handover);
  });

  test('Booking timeout after commit, then a safe retry: Leo Santiago switches core banking and Ella Reyes\'s check ends in Booking failed', async ({ as }) => {
    const { caseUrl: url } = requireCase(caseUrl, reference);
    const admin = await as(leo);
    const supervisor = await as(ella);

    await openSimulatedServices(admin.page);
    // Core banking stays switched on success (the carry-over in the header comment); a failed step restores it.
    await restoreNormalIfStepFails(admin.page, coreBanking, async () => {
      await setMode(admin.page, coreBanking, 'Timeout after commit', TIMEOUT_AFTER_COMMIT_CONFIRMATION);
      await expectWarningNames(admin.page, [{ service: coreBanking, mode: 'Timeout after commit' }]);
      await screenshotEvidence(admin.page, '3-01-failure-core-banking-switched-maria-santos');

      // The check waits for the service timeout (3 s on the e2e stack), then the case reads "Booking failed".
      await checkBooking(supervisor.page, mariaRetryPlan, url);
      await expectBookingFailed(supervisor.page, {
        message: TIMEOUT_MESSAGE,
        cause: 'timeout',
        maker: marco.name,
        checker: ella.name,
        checkerRole: ella.role,
      });
      await expectBookingFailedNotice(supervisor.page);
      await expectNoRetryBooking(supervisor.page);
      await screenshotEvidence(supervisor.page, '3-02-failure-booking-failed-maria-santos');

      // The warning names the simulated core banking while it stays switched.
      await openSimulatedServices(admin.page);
      await expectWarningNames(admin.page, [{ service: coreBanking, mode: 'Timeout after commit' }]);
    });
  });

  test('Booking timeout after commit, then a safe retry: Marco Bautista finds the case in Booking exceptions as Booking failed with the cause timeout', async ({ as }) => {
    const { caseUrl: url, reference: ref } = requireCase(caseUrl, reference);
    const { page } = await as(marco);

    await openBookingExceptions(page);

    await expectListedAsBookingFailed(page, { applicant: mariaAgain.applicant, reference: ref, caseUrl: url, cause: 'timeout' });
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '3-03-failure-booking-exceptions-maria-santos');

    await openExceptionLink(page, mariaAgain.applicant, ref, url);
    await expectBookingFailed(page, {
      message: TIMEOUT_MESSAGE,
      cause: 'timeout',
      maker: marco.name,
      checker: ella.name,
      checkerRole: ella.role,
    });
    await expect(mainButton(page, 'Retry booking')).toBeVisible();
  });

  test('Booking timeout after commit, then a safe retry: Leo Santiago switches core banking to Normal and Marco Bautista retries with the same key', async ({ as }) => {
    const { caseUrl: url } = requireCase(caseUrl, reference);
    const admin = await as(leo);
    const maker = await as(marco);

    await openSimulatedServices(admin.page);
    await restoreNormalIfStepFails(admin.page, coreBanking, async () => {
      await expectMode(admin.page, coreBanking, 'Timeout after commit');
      // Switching back to Normal asks for no confirmation (setMode fails if a dialog opens).
      await setMode(admin.page, coreBanking, 'Normal');
      await expectNoWarning(admin.page);

      await pressRetryBooking(maker.page, url, RETRY_CONFIRMATION);
      await screenshotEvidence(maker.page, '3-04-failure-retry-confirmation-maria-santos');

      await confirmOpenDialog(maker.page);
      await expectCaseStatus(maker.page, 'Disbursed');
      loanAccount = await readLoanAccount(maker.page);
      await expectNoBookingActions(maker.page);
      await screenshotEvidence(maker.page, '3-05-failure-retry-disbursed-maria-santos');
    });
  });

  test('Booking timeout after commit, then a safe retry: one loan account, the history in order, the records agree and the case leaves Booking exceptions', async ({ as }) => {
    const { caseUrl: url, reference: ref } = requireCase(caseUrl, reference);
    if (loanAccount === undefined) {
      throw new Error('The retry did not run, so there is no loan account to find in the history.');
    }
    const { page } = await as(marco);

    await page.goto(url);
    await expectCaseStatus(page, 'Disbursed');
    expect(await readLoanAccount(page), 'the loan account the case shows after the retry').toBe(loanAccount);
    await expectLoanAccount(page, { accountNumber: loanAccount });
    // The payout reference is read once from the disbursement panel, then matched in the history's last entry.
    const payoutReference = await expectDisbursement(page, {
      netAmount: mariaRetryPlan.bookingFigures.netProceeds,
      processingFeeDeducted: mariaRetryPlan.bookingFigures.processingFee,
      destination: mariaRetryPlan.destination,
    });
    await expectHistoryAfterRetry(page, {
      failureReason: TIMEOUT_HISTORY_REASON,
      bookedReason: `Booking retried with the same key; the earlier check stands. Loan account ${loanAccount} (Simulated core banking).`,
      disbursement: {
        netAmount: mariaRetryPlan.bookingFigures.netProceeds,
        processingFee: mariaRetryPlan.bookingFigures.processingFee,
        payoutReference,
      },
      destinationEnding: mariaRetryPlan.destination.slice(-4),
      signatureReference: requireEarlierStep(handover.signatureReference, 'signature reference', 'acceptance step'),
    });
    await expectRecordsAgree(page);
    await screenshotEvidence(page, '3-06-failure-history-after-retry-maria-santos');

    await expectNotInBookingExceptions(page, mariaAgain.applicant, ref);
  });

  test('Bureau outage refers instead of declining', async ({ as }) => {
    const admin = await as(leo);
    const officer = await as(paolo);
    await expectApplicantState(officer.page, mariaOutage.applicant, ['Disbursed', 'Disbursed'], `${F1_PART} and ${RETRY_PART}`);

    await openSimulatedServices(admin.page);
    await restoreNormalIfStepFails(admin.page, creditBureau, async () => {
      await setMode(admin.page, creditBureau, 'Outage', BUREAU_OUTAGE_CONFIRMATION);
      await expectWarningNames(admin.page, [{ service: creditBureau, mode: 'Outage' }]);
      await screenshotEvidence(admin.page, '3-07-failure-credit-bureau-outage-maria-santos');

      await submitApplication(officer.page, mariaOutage);

      await expectCasePage(officer.page, mariaOutageCase);
      await openCaseTab(officer.page, 'Decision');
      const bureau = afterHeading(decisionSummary(officer.page), 'Service results')
        .getByRole('listitem')
        .filter({ has: officer.page.getByRole('heading', { level: 4, name: 'Credit bureau', exact: true }) });
      await expect(bureau).toHaveCount(1);
      await expect(bureau.getByText('Simulated', { exact: true })).toBeVisible();
      await screenshotEvidence(officer.page, '3-08-failure-bureau-outage-referred-maria-santos');

      // Switching back to Normal asks for no confirmation, and the top of the page no longer names the bureau.
      await setMode(admin.page, creditBureau, 'Normal');
      await expectMode(admin.page, creditBureau, 'Normal');
      await expectNoWarning(admin.page);
      await expect(admin.page.getByText(/simulated credit bureau is in/)).toHaveCount(0);
    });
  });
});

test.describe('simulated services at phone width @phone-only', () => {
  test('Simulated services at phone width', async ({ as }) => {
    const { page } = await as(leo);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);

    await openSimulatedServices(page);

    // Each of the five services: its name, its "Simulated" label, its mode, its control and its Apply button.
    // The page is only read: the Apply button of every service is disabled, because no other mode is chosen.
    for (const service of ALL_SERVICES) {
      await expectMode(page, service, 'Normal');
      await expect(modeControl(page, service)).toBeVisible();
      await expect(applyButton(page, service)).toBeVisible();
      await expect(applyButton(page, service)).toBeDisabled();
      await expectEachOnScreen([serviceCard(page, service), modeControl(page, service), applyButton(page, service)]);
    }

    // The recent mode changes: the empty sentence on a fresh stack, or the entries a desktop run left, all on screen.
    const changes = recentChanges(page);
    await expect(changes).toBeVisible();
    const entries = changes.getByRole('listitem');
    await expect(entries.first().or(changes.getByText('No mode changes yet.', { exact: true }))).toBeVisible();
    await expectEachOnScreen(await entries.all());

    await expectNoWarning(page);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, '3-09-failure-simulated-services-phone-leo-santiago');
  });
});
