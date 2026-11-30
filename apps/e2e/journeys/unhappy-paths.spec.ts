import { type Page } from '@playwright/test';
import { allocation } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { CASE_PAGE_ADDRESS, requireCaseUrl, submitApplication } from '../helpers/application';
import { applicantCaseAddress, expectApplicantState } from '../helpers/cases';
import {
  afterHeading,
  decisionSummary,
  fact,
  readCaseReference,
  section,
  SIMULATED_OUTCOME_NOTE,
} from '../helpers/case-page';
import { openCaseTab } from '../helpers/case-tabs';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { confirmOpenDialog } from '../helpers/offer';
import { expectCaseStatus, mainArea, mainButton, waitUntilHydrated, watchActionRequests } from '../helpers/main-area';
import { expectStatusNotice, RECOMMENDED_NOTICE } from '../helpers/notices';
import {
  approverPanel,
  chooseRecommendation,
  expectApproverActions,
  expectDecisionLine,
  expectRecommendationConfirmation,
  expectRecommendationForm,
  fillNote,
  noteField,
  pickReason,
  pressSendRecommendation,
  reasonField,
  recommendationForm,
} from '../helpers/review';
import { ben, paolo, rina } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

// D, the unhappy paths of the approver's panel (design D1, D2): an approver whose authority does not cover the
// amount, and an approver on a case the loan officer recommended declining. Both continue a case an earlier
// file left (Rafael Gomez's disbursed F1 case, Nico Villareal's open one), find their applicant on the case
// list and check its state first. If that check fails, the step stops with a message naming the journey that
// should have left the case that way, and never works around it. Each group is a serial group, so a failed
// step skips the later ones. The phone project skips the desktop group and the desktop project skips the phone
// group, by the tag in the group's title.
//
// Spec gaps, reported rather than worked around:
// - automated-decision gives Rafael Gomez's referral only as the code REF_ABOVE_AUTO_LIMIT, so the reason's
//   sentence is not asserted; the banner, the score and the code are.
// - referral-recommendation says "a message says the recommendation differs from the automated recommendation"
//   for the reason fields, and gives the API's sentence for the same rule; the full sentence is asserted.

/** The sentence the recommendation form shows above the reason and note it requires for an override (referral-recommendation). */
const OVERRIDE_REASON_REQUIRED =
  'Give a reason and a note when the recommendation differs from the automated recommendation.';
/** The console's next-step sentence for an authority refusal (credit-approval, aim-28-29-ui-ux-hardening). */
const NEXT_APPROVER_SENTENCE =
  'Another approver whose authority covers this case must decide it. You can still decline it or return it to the loan officer.';
/** The console words the unavailable "Approve" as this prefix and the API's reason. */
const APPROVE_UNAVAILABLE_PREFIX = 'Approve is unavailable. ';

/**
 * Asserts the approver's panel says "Approve is unavailable. " and the spec's reason, in one element and in full.
 * The prefix is the console's label; the reason is matched exactly as the sentence after it.
 */
async function expectApproveUnavailableBecause(page: Page, reason: string): Promise<void> {
  const shown = approverPanel(page).getByText(`${APPROVE_UNAVAILABLE_PREFIX}${reason}`, { exact: true });
  await expect(shown).toHaveCount(1);
  await expect(shown).toBeVisible();
}

// --- Rafael Gomez's second case, phone ---------------------------------------------------------------

const BEN_REASON = '₱480,000.00 is above your approval authority of ₱250,000.00.';
const BEN_TITLE = 'Ben Castro on a ₱480,000.00 recommendation';

test.describe.serial('above the approver\'s authority at phone width @phone-only', () => {
  let caseUrl: string | undefined;

  test(`${BEN_TITLE}: Rafael Gomez has no open application`, async ({ as }) => {
    const rafael = allocation.aboveAuthority.phone.applicant;
    const { page } = await as(paolo);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);

    // He must have no open application: his F1 case is his one case, and it is disbursed.
    await expectApplicantState(page, rafael, ['Disbursed'], 'F1 at phone width (scored-case.spec.ts)');
    await expectNoHorizontalScroll(page);
  });

  test(`${BEN_TITLE}: Paolo Tan submits 500000.00 over 36 months and it is referred`, async ({ as }) => {
    const input = allocation.aboveAuthority.phone;
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, input));

    await openCaseTab(page, 'Overview');
    const banner = section(page, 'Decision outcome');
    await expect(banner.getByRole('heading', { level: 2 })).toHaveText('Referred for review');
    await expect(banner.getByText('Score 722, grade B', { exact: true })).toBeVisible();
    await expect(banner.getByText(SIMULATED_OUTCOME_NOTE, { exact: true })).toBeVisible();
    const request = section(page, 'Request and income');
    await expect(request.getByText('₱500,000.00 over 36 months', { exact: true })).toBeVisible();
    await expect(fact(request, 'Declared monthly income')).toHaveText('₱120,000.00');
    await expect(fact(request, 'Verified monthly income')).toHaveText('₱120,000.00');
    // One reason, and the spec names it by its code (automated-decision). The reasons are on the Decision tab.
    await openCaseTab(page, 'Decision');
    const reasons = afterHeading(decisionSummary(page), 'Reasons').getByRole('listitem');
    await expect(reasons).toHaveCount(1);
    await expect(reasons.getByText('REF_ABOVE_AUTO_LIMIT', { exact: true })).toBeVisible();
    await expectNoHorizontalScroll(page);
  });

  test(`${BEN_TITLE}: Paolo Tan recommends approval of the recommended terms`, async ({ as }) => {
    const { page } = await as(paolo);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    const requests = watchActionRequests(page);
    await page.goto(requireCaseUrl(caseUrl, 'earlier step'));
    await expectCaseStatus(page, 'Referred for review');
    await expectRecommendationForm(page);

    // Approving the recommended terms needs no reason: the form asks for none.
    const form = await chooseRecommendation(page, 'Approve');
    await expect(reasonField(form)).toHaveCount(0);
    await pressSendRecommendation(page);
    await expectRecommendationConfirmation(page);
    await expectNoHorizontalScroll(page);
    expect(requests.count(), 'action requests sent before the confirmation').toBe(0);

    await confirmOpenDialog(page);
    await expectCaseStatus(page, 'Recommended');
    await expectStatusNotice(page, RECOMMENDED_NOTICE);
    await expectNoHorizontalScroll(page);
  });

  test(BEN_TITLE, async ({ as }) => {
    const { page } = await as(ben);
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    const requests = watchActionRequests(page);
    await page.goto(requireCaseUrl(caseUrl, 'earlier step'));
    await expectCaseStatus(page, 'Recommended');

    const decision = approverPanel(page);
    await expect(decision).toBeVisible();
    await expect(decision.getByText('Your authority: up to ₱250,000.00 for grades A, B, C', { exact: true })).toBeVisible();

    // "Approve" is unavailable, with the reason and the next-step sentence, each in full.
    await expectApproveUnavailableBecause(page, BEN_REASON);
    const nextStep = decision.getByText(NEXT_APPROVER_SENTENCE, { exact: true });
    await expect(nextStep).toHaveCount(1);
    await expect(nextStep).toBeVisible();
    await expect(decision.getByText('This case is within your authority', { exact: true })).toHaveCount(0);

    // "Decline" and "Return to loan officer" stay available, and "Approve" cannot be pressed.
    await expectApproverActions(page, { approve: false, decline: true, returnToOfficer: true });
    await expect(mainButton(page, 'Approve')).toBeDisabled();
    expect(requests.count(), 'action requests sent by only opening the case').toBe(0);

    // The case still reads "Recommended", and the page fits the phone.
    await expectCaseStatus(page, 'Recommended');
    await expect(mainArea(page).getByRole('dialog')).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });
});

// --- Nico Villareal's REFERRED case, desktop ----------------------------------------------------------

const RINA_REASON = 'The loan officer recommended a decline. Return the case to change the recommendation, or decline it.';
const RINA_TITLE = "Rina Aquino on Nico Villareal's decline recommendation";
const NICO_NOTE = 'Instalment is too high for the declared income.';

test.describe.serial("a decline recommendation at desktop width @desktop-only", () => {
  let caseUrl: string | undefined;

  test(`${RINA_TITLE}: Nico Villareal's case is REFERRED`, async ({ as }) => {
    const { page } = await as(paolo);

    // He must have exactly one open case, REFERRED, left by "Second application for an applicant with an open one".
    const nico = allocation.secondApplication.desktop.applicant;
    await expectApplicantState(page, nico, ['Referred for review'], 'the second-application journey (duplicates.spec.ts)');
    caseUrl = await applicantCaseAddress(page, nico);
    await page.goto(caseUrl);
    await expect(page).toHaveURL(CASE_PAGE_ADDRESS);
    await readCaseReference(page);
    await expectCaseStatus(page, 'Referred for review');
    await expectRecommendationForm(page);
  });

  test(`${RINA_TITLE}: Paolo Tan chooses Decline, which shows the reason fields as required, and confirms`, async ({ as }) => {
    const { page } = await as(paolo);
    const requests = watchActionRequests(page);
    await page.goto(requireCaseUrl(caseUrl, 'earlier step'));
    await expectCaseStatus(page, 'Referred for review');
    await expectRecommendationForm(page);

    // Before the choice the form asks for no reason; choosing "Decline" differs from the automated recommendation.
    const form = recommendationForm(page);
    await waitUntilHydrated(page, 'Recommendation');
    await expect(reasonField(form)).toHaveCount(0);
    await expect(form.getByText(OVERRIDE_REASON_REQUIRED, { exact: true })).toHaveCount(0);

    await chooseRecommendation(page, 'Decline');
    await expect(reasonField(form)).toBeVisible();
    await expect(noteField(form)).toBeVisible();
    await expect(form.getByText(OVERRIDE_REASON_REQUIRED, { exact: true })).toHaveCount(1);

    await pickReason(form, 'Affordability');
    await fillNote(form, NICO_NOTE);

    await pressSendRecommendation(page);
    await expectRecommendationConfirmation(page);
    expect(requests.count(), 'action requests sent before the confirmation').toBe(0);

    await confirmOpenDialog(page);
    await expectCaseStatus(page, 'Recommended');
    await expectDecisionLine(page, 'Recommended by Paolo Tan: a decline. An approver decides next.');
    await expectStatusNotice(page, RECOMMENDED_NOTICE);
  });

  test(RINA_TITLE, async ({ as }) => {
    const { page } = await as(rina);
    const requests = watchActionRequests(page);
    await page.goto(requireCaseUrl(caseUrl, 'earlier step'));
    await expectCaseStatus(page, 'Recommended');
    await expectDecisionLine(page, 'Recommended by Paolo Tan: a decline. An approver decides next.');

    const decision = approverPanel(page);
    await expect(decision).toBeVisible();

    // "Approve" is unavailable, with the reason in full.
    await expectApproveUnavailableBecause(page, RINA_REASON);
    // The panel does not say another approver must decide: nobody can approve a recommended decline.
    await expect(decision.getByText(NEXT_APPROVER_SENTENCE, { exact: true })).toHaveCount(0);
    await expect(decision.getByText(/another approver/i)).toHaveCount(0);

    // "Decline" and "Return to loan officer" are available, and "Approve" cannot be pressed.
    await expectApproverActions(page, { approve: false, decline: true, returnToOfficer: true });
    await expect(mainButton(page, 'Approve')).toBeDisabled();
    expect(requests.count(), 'action requests sent by only opening the case').toBe(0);
    await expectCaseStatus(page, 'Recommended');
  });
});
