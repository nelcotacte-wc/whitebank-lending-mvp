import { expect, type Locator, type Page } from '@playwright/test';
import { afterHeading, decisionSummary, fact, factLabels, factValues, section, SIMULATED_OUTCOME_NOTE } from './case-page';
import { caseTab, openCaseTab } from './case-tabs';

// Assertions for the decision record and the replay check on the case page.

const RECORD_HEADINGS = ['Rule results', 'Score breakdown', 'Recommended terms', 'Versions used', 'Service results'] as const;
const VERSION_LABELS = ['Product', 'Rule set', 'Scorecard', 'Engine'] as const;

/**
 * The decision record of a scored case: on the Decision tab the five headings, the service results each labelled
 * "Simulated" and the score breakdown total; then, on the Overview, the outcome's simulated-results note.
 * Leaves the Overview open.
 */
export async function expectDecisionRecord(page: Page, expected: { readonly totalScore: string }): Promise<void> {
  await openCaseTab(page, 'Decision');
  const summary = decisionSummary(page);
  for (const heading of RECORD_HEADINGS) {
    await expect(summary.getByRole('heading', { level: 3, name: heading, exact: true })).toBeVisible();
  }

  const services = afterHeading(summary, 'Service results').getByRole('listitem');
  for (const service of ['Credit bureau', 'KYC/AML screening']) {
    const item = services.filter({ has: page.getByRole('heading', { level: 4, name: service, exact: true }) });
    await expect(item).toHaveCount(1);
    await expect(item.getByText('Simulated', { exact: true })).toBeVisible();
  }

  const breakdown = summary.getByRole('table', { name: 'Score breakdown' });
  const totalRow = breakdown.getByRole('row', { name: /^Total score/ });
  await expect(totalRow.getByRole('rowheader', { name: 'Total score', exact: true })).toBeVisible();
  await expect(totalRow.getByRole('cell')).toHaveText(expected.totalScore);

  await openCaseTab(page, 'Overview');
  await expect(section(page, 'Decision outcome').getByText(SIMULATED_OUTCOME_NOTE, { exact: true })).toBeVisible();
}

/** The four version values under "Versions used", with their labels. */
async function versionsIn(list: Locator): Promise<{ readonly labels: string[]; readonly values: string[] }> {
  await expect(factValues(list)).toHaveCount(VERSION_LABELS.length);
  return {
    labels: (await factLabels(list).allTextContents()).map((text) => text.trim()),
    values: (await factValues(list).allTextContents()).map((text) => text.trim()),
  };
}

/**
 * Reads the stored versions on the Decision tab, then opens the Decision record tab, chooses "Run replay check"
 * and expects the match message there, with the versions the replay used equal to the stored ones, each present.
 */
export async function runReplayCheckAndExpectMatch(page: Page): Promise<void> {
  await openCaseTab(page, 'Decision');
  const recorded = await versionsIn(afterHeading(decisionSummary(page), 'Versions used'));

  await openCaseTab(page, 'Decision record');
  await page.getByRole('link', { name: 'Run replay check' }).click();
  await expect(page).toHaveURL((url) => url.searchParams.get('tab') === 'record' && url.searchParams.get('replay') === '1');
  await expect(caseTab(page, 'Decision record')).toHaveAttribute('aria-current', 'page');

  const replay = section(page, 'Replay result');
  await expect(replay.getByText('Replay matches the stored decision', { exact: true })).toBeVisible();
  await expect(replay.getByText('Replay does not match the stored decision')).toHaveCount(0);
  await expect(replay.getByText('Cannot replay this decision')).toHaveCount(0);

  const replayed = await versionsIn(afterHeading(replay, 'Versions used by the replay'));
  expect(replayed.labels).toEqual(VERSION_LABELS);
  expect(recorded.labels).toEqual(VERSION_LABELS);
  for (const value of replayed.values) {
    expect(value, 'a version the replay used').not.toBe('');
  }
  expect(replayed.values).toEqual(recorded.values);
}

/** The value next to `label` in the case page's "Decision record" section. Open the Decision record tab first (`openCaseTab`). */
export function recordFact(page: Page, label: string): Locator {
  return fact(section(page, 'Decision record'), label);
}
