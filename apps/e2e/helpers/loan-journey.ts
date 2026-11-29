import { expect, type Page } from '@playwright/test';
import {
  type ExpectedBookingFigures,
  enterDestination,
  expectBookingPanel,
  expectCheckPanel,
  expectConfirmationText,
  expectNoCheckAction,
  pressCheck,
  pressSubmitBooking,
} from './booking';
import { screenshotEvidence } from './evidence';
import { expectNoHorizontalScroll } from './layout';
import { expectPaidOutNotice } from './loan-records';
import { expectCaseStatus, watchActionRequests } from './main-area';
import { expectStatusNotice } from './notices';
import {
  confirmOpenDialog,
  type ExpectedOffer,
  expectAcceptance,
  expectAcceptanceConfirmation,
  expectNoOfferYet,
  expectPreparedOffer,
  expectStatementRequired,
  pressPrepareOffer,
  pressRecordAcceptance,
  stateBorrowerAccepted,
} from './offer';
import { marco, paolo } from './users';

// The steps F1, F2 and the booking-timeout journey share once a case is approved: Paolo Tan prepares the offer and
// records the borrower's acceptance, Marco Bautista submits the booking, the maker's view, and Ella Reyes checks.
// Each step takes a plan from the journey (the spec's figures and sentences for that applicant) and holds no
// figure. Lifted from scored-case.spec.ts so that every journey uses the same steps and the same strict checks.

/**
 * What one journey carries from the approved case to the check. Every figure is the spec's. The steps work on this
 * alone; a journey that takes its own key-step screenshots (the failure journey, part 3) uses just this.
 */
export interface LoanFlowSteps {
  readonly applicant: string;
  readonly destination: string;
  /** The status the case reads before the offer is prepared: "Auto-approved" for F1, "Approved" for F2. */
  readonly statusBeforeOffer: string;
  readonly offer: ExpectedOffer;
  readonly acceptanceSentence: string;
  /** The confirmation's line about a difference from the request, or null when the offer is what was requested. */
  readonly acceptanceDifference: string | null;
  readonly bookingFigures: ExpectedBookingFigures;
  readonly submitSentence: string;
  readonly checkSentence: string;
  /** Phone width: every step's page must fit without horizontal scrolling. */
  readonly fitsWithoutSideScroll: boolean;
}

/** How the steps name their key-step screenshots (design D9). Only F1 and F2 take them from these steps. */
export interface LoanFlowShots {
  /** The applicant as the screenshot names write it. */
  readonly slug: string;
  /** The screenshot part (design D9): 1 for F1, 2 for F2. */
  readonly part: 1 | 2;
  /** The screenshot flow name: "f1" or "f2". */
  readonly flow: 'f1' | 'f2';
  /** The screenshot step number of the first step this file takes. */
  readonly firstStep: number;
}

/** What F1 and F2 carry: the steps and the screenshot names. The harness reads these literals for the names. */
export type LoanFlowPlan = LoanFlowSteps & LoanFlowShots;

/** A plan with or without screenshot names. Without them the steps take no key-step screenshot. */
type AnyLoanFlowPlan = LoanFlowSteps & Partial<LoanFlowShots>;

/** Values one step leaves for the next. The loan account number is read for the records step (group 7). */
export interface LoanHandover {
  signatureReference?: string;
  loanAccount?: string;
}

export const NOTICES = {
  offerPrepared: "Offer prepared. Record the borrower's acceptance next.",
  accepted: 'Acceptance recorded. Loan operations books the loan next.',
  submitted: 'Booking submitted. A loan operations supervisor checks it next.',
} as const;

/** `<part>-<step>-<flow>-<what>-<applicant>` (design D9): the step number is two digits. */
export function stepName(plan: LoanFlowShots, offset: number, what: string): string {
  return `${String(plan.part)}-${String(plan.firstStep + offset).padStart(2, '0')}-${plan.flow}-${what}-${plan.slug}`;
}

/** Takes the key-step screenshot the plan names, or nothing when the plan has no screenshot names. */
async function keyStep(page: Page, plan: AnyLoanFlowPlan, name: (shots: LoanFlowShots) => string): Promise<void> {
  const { slug, part, flow, firstStep } = plan;
  if (slug !== undefined && part !== undefined && flow !== undefined && firstStep !== undefined) {
    await screenshotEvidence(page, name({ slug, part, flow, firstStep }));
  }
}

/** At phone width, asserts the page fits without horizontal scrolling. Other widths are not asked. */
export async function expectFits(page: Page, plan: Pick<LoanFlowSteps, 'fitsWithoutSideScroll'>): Promise<void> {
  if (plan.fitsWithoutSideScroll) {
    await expectNoHorizontalScroll(page);
  }
}

/** Paolo Tan prepares the offer and records the borrower's acceptance, each behind its own check. */
export async function prepareOfferAndRecordAcceptance(
  page: Page,
  plan: AnyLoanFlowPlan,
  caseUrl: string,
  handover: LoanHandover,
): Promise<void> {
  const requests = watchActionRequests(page);
  await page.goto(caseUrl);
  await expectCaseStatus(page, plan.statusBeforeOffer);
  await expectNoOfferYet(page);
  await expectFits(page, plan);

  await pressPrepareOffer(page);
  await expectPreparedOffer(page, plan.offer);
  await expectStatusNotice(page, NOTICES.offerPrepared);
  await expectFits(page, plan);
  await keyStep(page, plan, (shots) => stepName(shots, 0, 'offer-prepared'));

  // Nothing is sent until the borrower's acceptance is stated and the confirmation is confirmed.
  const sentBefore = requests.count();
  await pressRecordAcceptance(page);
  await expectStatementRequired(page);
  await stateBorrowerAccepted(page);
  await pressRecordAcceptance(page);
  await expectAcceptanceConfirmation(page, { figures: plan.acceptanceSentence, difference: plan.acceptanceDifference });
  await expectFits(page, plan);
  expect(requests.count(), 'action requests sent before the confirmation').toBe(sentBefore);

  await confirmOpenDialog(page);
  await expectCaseStatus(page, 'Offer accepted');
  handover.signatureReference = await expectAcceptance(page, { borrower: plan.applicant, recorder: paolo.name });
  await expectStatusNotice(page, NOTICES.accepted);
  await expectFits(page, plan);
  await keyStep(page, plan, (shots) => stepName(shots, 1, 'offer-accepted'));
}

/** Marco Bautista opens the accepted case and submits the booking to the synthetic destination. */
export async function submitBooking(page: Page, plan: AnyLoanFlowPlan, caseUrl: string, handover: LoanHandover): Promise<void> {
  const signatureReference = handover.signatureReference;
  if (signatureReference === undefined) {
    throw new Error('The acceptance did not run, so there is no signature reference to find in the checklist.');
  }
  const requests = watchActionRequests(page);
  await page.goto(caseUrl);
  await expectCaseStatus(page, 'Offer accepted');
  await expectBookingPanel(page, { signatureReference, figures: plan.bookingFigures });
  await expectFits(page, plan);

  await enterDestination(page, plan.destination);
  await pressSubmitBooking(page);
  await expectConfirmationText(page, plan.submitSentence);
  await expectFits(page, plan);
  expect(requests.count(), 'action requests sent before the confirmation').toBe(0);

  await confirmOpenDialog(page);
  await expectCaseStatus(page, 'Booking pending check');
  await expectStatusNotice(page, NOTICES.submitted);
  await expectFits(page, plan);
  await keyStep(page, plan, (shots) => stepName(shots, 2, 'booking-submitted'));
}

/** The maker of the booking has the case open: no check action, and the rule in words. */
export async function expectMakerSeesNoCheckAction(page: Page, plan: LoanFlowPlan): Promise<void> {
  await expectCaseStatus(page, 'Booking pending check');
  await expectNoCheckAction(page);
  await expectFits(page, plan);
  await screenshotEvidence(page, stepName(plan, 3, 'maker-no-check'));
}

/**
 * A supervisor other than the maker opens the booking pending check, presses the check and confirms. It stops
 * there: what the check ends in (a booked and paid out case, or a failure) is the journey's to assert.
 */
export async function checkBooking(page: Page, plan: AnyLoanFlowPlan, caseUrl: string): Promise<void> {
  const requests = watchActionRequests(page);
  await page.goto(caseUrl);
  await expectCaseStatus(page, 'Booking pending check');
  await expectCheckPanel(page, { maker: marco.name, figures: plan.bookingFigures, destination: plan.destination });
  await expectFits(page, plan);

  await pressCheck(page);
  await expectConfirmationText(page, plan.checkSentence);
  await expectFits(page, plan);
  expect(requests.count(), 'action requests sent before the confirmation').toBe(0);

  await confirmOpenDialog(page);
}

/** Ella Reyes, a different supervisor, checks the booking: the case is booked and paid out. */
export async function checkBookDisburse(page: Page, plan: LoanFlowPlan, caseUrl: string, handover: LoanHandover): Promise<void> {
  await checkBooking(page, plan, caseUrl);
  await expectCaseStatus(page, 'Disbursed');
  handover.loanAccount = await expectPaidOutNotice(page);
  await expectFits(page, plan);
  await screenshotEvidence(page, stepName(plan, 4, 'checked-and-disbursed'));
}
