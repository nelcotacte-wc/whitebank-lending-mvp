import { type Locator, type Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { confirmSignOut } from '../helpers/shell';
import { signIn } from '../helpers/sign-in';
import { ben, paolo, rina } from '../helpers/users';

/** The first page's heading, inside its own `main`. */
const mainHeading = (page: Page, name: string): Locator =>
  page.getByRole('main').getByRole('heading', { level: 1, name });

// The sign-in step types a password, so no trace is kept (design D8).
test.use({ trace: 'off' });

// Desktop only (browser-journeys: Back and the sign-in page behave in the browser): the account budget is in the README.

test('a signed-in user who opens the sign-in address is taken to the case list @desktop-only', async ({ as }) => {
  const { page } = await as(paolo);

  await page.goto('/sign-in');

  await expect(page).toHaveURL(/\/cases$/);
  await expect(mainHeading(page, 'Cases')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0);
});

test('Back after sign-in does not show the sign-in form @desktop-only', async ({ page }) => {
  // One real sign-in. The spec names Paolo Tan; Rina Aquino has more room under the limit (README, "Sign-in budget").
  await signIn(page, rina);
  await expect(mainHeading(page, 'Cases')).toBeVisible();

  await page.goBack();

  await expect(page).not.toHaveURL(/\/sign-in/);
  await expect(page.getByRole('button', { name: 'Sign in' })).toHaveCount(0);
});

test('Back after sign-out shows the sign-in page and no signed-in page @desktop-only', async ({ as }) => {
  const { page } = await as(ben);
  await page.goto('/cases');
  await expect(mainHeading(page, 'Cases')).toBeVisible();
  // A second signed-in page, so Back after sign-out has a signed-in page to return to.
  await page.goto('/no-such-page');
  await expect(mainHeading(page, 'Page not found')).toBeVisible();

  await confirmSignOut(page);
  await expect(page).toHaveURL(/\/sign-in$/);

  await page.goBack();

  await expect(page).toHaveURL(/\/sign-in/);
  await expect(page.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading', { level: 1, name: 'Cases' })).toHaveCount(0);
});
