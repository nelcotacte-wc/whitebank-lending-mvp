import { type Page } from '@playwright/test';
import { expect, test } from '../fixtures';
import { expectNoHorizontalScroll } from '../helpers/layout';
import { consoleUrl, signIn, signInToLanding } from '../helpers/sign-in';
import { ben, ella, leo, marco, paolo, rina, SAVED_SESSION_USERS, type SeededUser } from '../helpers/users';
import { PHONE_WIDTH } from '../viewports';

// These journeys type a password, so no trace is kept (design D8).
test.use({ trace: 'off' });

/**
 * The landing page's two lines "Signed in as <name>" and "Role <role>", each matched in full. Scoped to those
 * lines because the admin console also names the administrator in its recent mode changes, once a failure journey
 * has switched a mode earlier in the run (AIM-10 part 2).
 */
async function expectSignedInAs(page: Page, name: string, role: string): Promise<void> {
  await expect(page.getByRole('paragraph').filter({ hasText: /^Signed in as / })).toHaveText(`Signed in as ${name}`);
  await expect(page.getByRole('paragraph').filter({ hasText: /^Role / })).toHaveText(`Role ${role}`);
}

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

    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await expectSignedInAs(page, user.name, user.role);
    // Exactly these links, in this order, in the "Available now" list.
    await expect(page.getByRole('list', { name: 'Available now' }).getByRole('link')).toHaveText([...links]);
    await expectNoHorizontalScroll(page);
  });
}

test('tenant administrator lands on the admin console', async ({ page }) => {
  await signIn(page, leo);

  await expect(page.getByRole('heading', { level: 1, name: 'Admin console' })).toBeVisible();
  await expectSignedInAs(page, 'Leo Santiago', 'Tenant administrator');
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

// Saved sessions, no sign-in: keeps each account under its sign-in limit (design D5).
for (const user of SAVED_SESSION_USERS) {
  test(`landing page fits at phone width for ${user.name} @phone-only`, async ({ as }) => {
    const { page } = await as(user);
    await page.goto('/');

    await expectSignedInAs(page, user.name, user.role);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    expect(page.viewportSize()?.width).toBe(PHONE_WIDTH);
    await expectNoHorizontalScroll(page);
  });
}

test('sign out returns to the sign-in page and ends the session @desktop-only', async ({ page }) => {
  await signInToLanding(page, ben);

  await page.getByRole('button', { name: 'Sign out' }).click();

  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Staff console' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();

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
