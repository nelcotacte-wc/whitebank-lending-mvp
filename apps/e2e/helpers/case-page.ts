import { expect, type Locator, type Page } from '@playwright/test';
import { openCaseTab } from './case-tabs';

// Shared assertions for the case page, with the wording the page renders. The spec's tables are
// shorthand ("742, A" is rendered "Score 742, grade A"), so callers pass the rendered wording and
// every value is matched in full.

const NO_REASONS_TEXT = 'No reasons: nothing triggered a referral or a decline.';
export const SIMULATED_OUTCOME_NOTE = 'Decided using simulated bureau and screening results.';

type Banner = 'Auto-approved' | 'Referred for review' | 'Auto-declined';

export interface ExpectedCase {
  readonly applicant: string;
  /** For example "₱150,000.00 over 24 months". */
  readonly request: string;
  readonly declaredIncome: string;
  readonly verifiedIncome: string;
  readonly banner: Banner;
  /** For example "Score 742, grade A", or "Not scored". */
  readonly scoreLine: string;
  /** Each reason as the page words it: a full string, or a pattern anchored at the start. Empty means none. */
  readonly reasons: readonly (string | RegExp)[];
}

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** The section of the case page named by its heading, for example "Request and income". */
export function section(page: Page, name: string): Locator {
  return page.getByRole('region', { name, exact: true });
}

/** The decision summary card: reasons, rule results, score breakdown, terms, versions, services. */
export function decisionSummary(page: Page): Locator {
  return section(page, 'Decision summary');
}

/**
 * The case page's header block, which holds the applicant's facts. It is a plain `header`
 * inside `main` with no role, so this is the one place that reaches it structurally.
 */
export function caseHeader(page: Page): Locator {
  return page.locator('main > header');
}

// Term and value pairs (`dt` and `dd`) have no role in the accessibility tree. These three
// functions are the only place that reaches them, always inside a scope the caller names.

/** The terms (labels) of the definition list inside `scope`. */
export function factLabels(scope: Locator): Locator {
  return scope.locator('dt');
}

/** The definitions (values) of the definition list inside `scope`. */
export function factValues(scope: Locator): Locator {
  return scope.locator('dd');
}

/** The value next to a label in a definition list inside `scope`. */
export function fact(scope: Locator, label: string): Locator {
  return factLabels(scope)
    .filter({ hasText: new RegExp(`^${escapeRegExp(label)}$`) })
    .locator('xpath=following-sibling::dd');
}

/** The case reference (for example "APP-0001") from the case page's h1. Throws when it is missing. */
export async function readCaseReference(page: Page): Promise<string> {
  const heading = page.getByRole('heading', { level: 1, name: /^APP-/ });
  await expect(heading).toBeVisible();
  const reference = (await heading.textContent())?.trim();
  if (reference === undefined || reference === '') {
    throw new Error(`The case page at ${page.url()} shows no case reference.`);
  }
  return reference;
}

/**
 * The time of a history entry. It is a `time` element with a `datetime` attribute and no role
 * to find it by, so this is the one place that reaches it, inside the entry the caller names.
 */
export function historyTime(entry: Locator): Locator {
  return entry.locator('time');
}

/**
 * The text of each reason in the reasons list. The text is a `span` and its code a separate
 * `code` element, neither with a role, so this is the one place that tells them apart.
 */
function reasonTexts(items: Locator): Locator {
  return items.locator('span');
}

/** The element straight after an h3 of the decision summary: its list, table or text. */
export function afterHeading(scope: Locator, heading: string): Locator {
  return scope.getByRole('heading', { level: 3, name: heading, exact: true }).locator('xpath=following-sibling::*[1]');
}

/**
 * Asserts the case page for a freshly submitted application: header, outcome banner and amounts (Overview tab),
 * then the reasons (Decision tab). Leaves the Decision tab open.
 */
export async function expectCasePage(page: Page, expected: ExpectedCase): Promise<void> {
  await expect(page.getByRole('heading', { level: 1, name: /^APP-/ })).toBeVisible();
  await openCaseTab(page, 'Overview');
  await expect(fact(caseHeader(page), 'Applicant')).toHaveText(expected.applicant);

  const banner = section(page, 'Decision outcome');
  await expect(banner.getByRole('heading', { level: 2 })).toHaveText(expected.banner);
  await expect(banner.getByText(expected.scoreLine, { exact: true })).toBeVisible();
  await expect(banner.getByText(SIMULATED_OUTCOME_NOTE, { exact: true })).toBeVisible();

  const request = section(page, 'Request and income');
  await expect(request.getByText(expected.request, { exact: true })).toBeVisible();
  await expect(fact(request, 'Declared monthly income')).toHaveText(expected.declaredIncome);
  await expect(fact(request, 'Verified monthly income')).toHaveText(expected.verifiedIncome);

  await openCaseTab(page, 'Decision');
  const reasons = afterHeading(decisionSummary(page), 'Reasons');
  if (expected.reasons.length === 0) {
    await expect(reasons).toHaveText(NO_REASONS_TEXT);
  } else {
    const items = reasons.getByRole('listitem');
    await expect(items).toHaveCount(expected.reasons.length);
    for (const reason of expected.reasons) {
      const text = typeof reason === 'string' ? new RegExp(`^${escapeRegExp(reason)}`) : reason;
      await expect(reasonTexts(items).filter({ hasText: text })).toHaveCount(1);
      if (typeof reason === 'string') {
        await expect(items.getByText(reason, { exact: true })).toBeVisible();
      }
    }
  }
}
