import { expect, test } from '../fixtures';
import { paolo } from '../helpers/users';

// The titles are the contract with scripts/check-evidence.mjs: it finds each test by the
// marker "deliberate failure (a)", "deliberate failure (b)" or "passing journey (c)".
// Test (b) lives in evidence-sign-in.selfcheck.ts, because `test.use({ trace: 'off' })`
// applies to a whole file and these two keep the project's `retain-on-failure` trace.
// Keep the markers and the script in step.

test('deliberate failure (a): case list opened through as(paolo), no password typed, keeps a screenshot and a trace', async ({ as }) => {
  // The page of an `as()` context (a saved session, no sign-in), as the journeys use it, so the
  // run shows that such a context keeps failure evidence.
  const { page } = await as(paolo);
  await page.goto('/cases');
  await expect(page.getByRole('heading', { level: 1, name: 'Cases' })).toBeVisible();
  // This heading never exists, so the test really fails and Playwright keeps its evidence.
  await expect(page.getByRole('heading', { name: 'A heading that never exists' })).toBeVisible({ timeout: 1000 });
});

test('passing journey (c): the sign-in page shows Sign in and keeps no evidence', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});
