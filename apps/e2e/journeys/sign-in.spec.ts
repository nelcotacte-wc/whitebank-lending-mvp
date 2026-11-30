import { type Locator, type Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { confirmSignOut, expectShellIdentity, mainNavigation, openShellMenu } from '../helpers/shell';
import { consoleUrl, signIn, signInToFirstPage } from '../helpers/sign-in';
import { ben, ella, leo, marco, paolo, rina, SAVED_SESSION_USERS, type SeededUser } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

/** The first page's heading, inside its own `main`. */
const mainHeading = (page: Page, name: string): Locator =>
  page.getByRole('main').getByRole('heading', { level: 1, name });

// These journeys type a password, so no trace is kept (design D8).
test.use({ trace: 'off' });

const staffLanding: readonly { readonly user: SeededUser; readonly links: readonly string[] }[] = [
  { user: paolo, links: ['Case list', 'New application'] },
  { user: rina, links: ['Case list'] },
  { user: ben, links: ['Case list'] },
  { user: marco, links: ['Case list'] },
  { user: ella, links: ['Case list'] },
];

for (const { user, links } of staffLanding) {
  test(`staff roles land on the staff console: ${user.name} (${user.role}) sees ${links.join(' and ')}`, async ({ page }) => {
    await signIn(page, user);

    await expect(mainHeading(page, 'Cases')).toBeVisible();
    // Below 768 px the name, role, links and "Sign out" are in the menu.
    await openShellMenu(page);
    await expectShellIdentity(page, user.name, user.role);
    // Exactly these links, in this order, in the shell's navigation.
    await expect(mainNavigation(page).getByRole('link')).toHaveText([...links]);
    await expectNoHorizontalScroll(page);
  });
}

test('tenant administrator lands on the admin console', async ({ page }) => {
  await signIn(page, leo);

  await expect(mainHeading(page, 'Simulated services')).toBeVisible();
  await openShellMenu(page);
  await expectShellIdentity(page, 'Leo Santiago', 'Tenant administrator');
  await expectNoHorizontalScroll(page);
});

// Saved sessions, no sign-in: keeps each account under its sign-in limit (design D5).
for (const user of SAVED_SESSION_USERS) {
  test(`first page fits at phone width for ${user.name} @phone-only`, async ({ as }) => {
    const { page } = await as(user);
    await page.goto('/');

    await expect(mainHeading(page, user.console === 'admin' ? 'Simulated services' : 'Cases')).toBeVisible();
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await openShellMenu(page);
    await expectShellIdentity(page, user.name, user.role);
    await expectNoHorizontalScroll(page);
  });
}

test('sign out returns to the sign-in page and ends the session @desktop-only', async ({ page }) => {
  await signInToFirstPage(page, ben);

  await confirmSignOut(page);

  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

  // The console's root address, opened again with no session.
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('loan officer at the admin console is pointed to the staff console @desktop-only', async ({ page, context }) => {
  await signIn(page, paolo, 'admin');

  const alert = page.getByRole('alert').filter({ hasText: 'This account uses the' });
  await expect(alert).toHaveText(`This account uses the staff console at ${consoleUrl('staff')}.`);
  await expect(page).toHaveURL(/\/sign-in$/);
  expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain('wb_admin_session');

  await page.goto(new URL('/', consoleUrl('admin')).toString());
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Admin console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('tenant administrator at the staff console is pointed to the admin console @desktop-only', async ({ page, context }) => {
  await signIn(page, leo, 'staff');

  const alert = page.getByRole('alert').filter({ hasText: 'This account uses the' });
  await expect(alert).toHaveText(`This account uses the admin console at ${consoleUrl('admin')}.`);
  await expect(page).toHaveURL(/\/sign-in$/);
  expect((await context.cookies()).map((cookie) => cookie.name)).not.toContain('wb_backoffice_session');

  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

// Saved session, no sign-in, at both widths: an address with no page, opened by a signed-in user.
test('unknown address shows the not-found page with a way back to the case list', async ({ as }) => {
  const { page } = await as(paolo);

  await page.goto('/no-such-page');

  await expect(mainHeading(page, 'Page not found')).toBeVisible();
  const back = page.getByRole('main').getByRole('link', { name: 'Back to cases', exact: true });
  await expect(back).toBeVisible();
  // The shell is still around the page: its menu holds the user's name, role and "Sign out".
  await openShellMenu(page);
  await expectShellIdentity(page, paolo.name, paolo.role);
  await expectNoHorizontalScroll(page);

  await back.click();

  await expect(page).toHaveURL(/\/cases$/);
  await expect(mainHeading(page, 'Cases')).toBeVisible();
});
