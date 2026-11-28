import { expect, test } from '@playwright/test';
import { demoPassword, typePassword } from '../helpers/sign-in';
import { ella } from '../helpers/users';

// This journey types the demo password, so no trace is kept (design D8). It is the file's
// only test: `test.use` applies to the whole file. Found by scripts/check-evidence.mjs
// through the marker "deliberate failure (b)" in the title.
test.use({ trace: 'off' });

test('deliberate failure (b): sign-in as Ella Reyes keeps a screenshot, no trace and no password in any kept file', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email').fill(ella.email);

  // `typePassword` sets the value without a titled step: `fill` would keep `Fill "<password>"`
  // in the HTML and JSON reports.
  const passwordField = page.getByLabel('Password');
  await typePassword(page, demoPassword());
  // The field holds a value now (the assertion shows none), and it is a masked input.
  await expect(passwordField).not.toHaveValue('');
  await expect(passwordField).toHaveAttribute('type', 'password');

  // Clear it before the failure: Playwright writes the page's input values to
  // error-context.md whatever the trace setting. An empty value carries no secret.
  await passwordField.fill('');

  // Deliberately wrong, and before the form is submitted: no sign-in attempt is made.
  await expect(page.getByRole('heading', { name: 'A heading that never exists' })).toBeVisible({ timeout: 1000 });
});
