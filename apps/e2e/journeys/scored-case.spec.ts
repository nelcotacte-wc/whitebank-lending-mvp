import { type Page } from '@playwright/test';
import { allocation, type ApplicantInput } from '../fixtures/applicants';
import { expect, test } from '../fixtures';
import { submitApplication } from '../helpers/application';
import { expectCasePage, historyTime, section, type ExpectedCase } from '../helpers/case-page';
import { expectDecisionRecord, recordFact, runReplayCheckAndExpectMatch } from '../helpers/decision-record';
import { screenshotEvidence } from '../helpers/evidence';
import { expectEachOnScreen, expectNoHorizontalScroll } from '../helpers/layout';
import { paolo } from '../helpers/users';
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

function requireCaseUrl(caseUrl: string | undefined): string {
  if (caseUrl === undefined) {
    throw new Error('The auto-approved submission did not run, so there is no case to open.');
  }
  return caseUrl;
}

test.describe.serial('auto-approved case, decision record and replay at desktop width @desktop-only', () => {
  let caseUrl: string | undefined;

  test('each outcome at desktop width: Maria Santos is auto-approved with no reasons', async ({ as }) => {
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, maria.input));

    await expectCasePage(page, maria.expected);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, 'f1-auto-approved-maria-santos');
  });

  test('decision record with simulated labels', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl));

    await expectDecisionRecord(page, { totalScore: maria.totalScore });
    await screenshotEvidence(page, 'f1-decision-record-maria-santos');
  });

  test('replay check matches', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl));

    await runReplayCheckAndExpectMatch(page);
    await screenshotEvidence(page, 'f1-replay-matches-maria-santos');
  });
});

test.describe.serial('auto-approved case, decision record and replay at phone width @phone-only', () => {
  let caseUrl: string | undefined;

  test('each outcome at phone width: Rafael Gomez is auto-approved with no reasons', async ({ as }) => {
    const { page } = await as(paolo);

    ({ caseUrl } = await submitApplication(page, rafael.input));

    await expectCasePage(page, rafael.expected);
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, 'f1-auto-approved-rafael-gomez');
  });

  test('decision record with simulated labels', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl));

    await expectDecisionRecord(page, { totalScore: rafael.totalScore });
    await screenshotEvidence(page, 'f1-decision-record-rafael-gomez');
  });

  test('replay check matches', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl));

    await runReplayCheckAndExpectMatch(page);
    await screenshotEvidence(page, 'f1-replay-matches-rafael-gomez');
  });

  test('decision record at phone width reads without sideways scrolling', async ({ as }) => {
    const { page } = await as(paolo);
    await page.goto(requireCaseUrl(caseUrl));
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);

    // The outcome, the amounts, the reasons, the decision record and the history are all on screen.
    await expectCasePage(page, rafael.expected);
    await expect(recordFact(page, 'Amount')).toHaveText(rafael.expected.request);
    await expectDecisionRecord(page, { totalScore: rafael.totalScore });
    await expectHistoryOfAnAutoApprovedCase(page);

    await expectEachOnScreen(
      ['Decision outcome', 'Request and income', 'Decision summary', 'Decision record', 'History'].map((name) => section(page, name)),
    );
    await expectNoHorizontalScroll(page);
    await screenshotEvidence(page, 'f1-decision-record-phone-rafael-gomez');
  });
});
