import { expect, type Locator, type Page } from '@playwright/test';
import { type ConsoleName } from './users';

// Locators for the console shell (AIM-32): the side panel from 768 px up, the top bar with a "Menu" button below it.
// The shell draws no `main`; each page keeps its own, so page content is found inside `mainArea`, never here.

/** The shell shows its side panel from this width up and a top bar with a menu below it. */
export const SHELL_PANEL_MIN_WIDTH = 768;

/** The first page of each console: the heading a signed-in user lands on. */
export const FIRST_PAGE_HEADING: Record<ConsoleName, string> = { staff: 'Cases', admin: 'Simulated services' };

/** The shell's side panel (a complementary landmark). At phone width it holds the menu. */
export function shellPanel(page: Page): Locator {
  return page.getByRole('complementary');
}

/** The shell's navigation, named "Main". */
export function mainNavigation(page: Page): Locator {
  return page.getByRole('navigation', { name: 'Main', exact: true });
}

/** Whether the page is narrower than the side panel's breakpoint. */
export function isPhoneWidth(page: Page): boolean {
  const width = page.viewportSize()?.width;
  if (width === undefined) {
    throw new Error('The shell helpers need a page with a viewport size.');
  }
  return width < SHELL_PANEL_MIN_WIDTH;
}

/** Below 768 px, opens the "Menu" and waits for it to read as open. From 768 px up the panel is always open: does nothing. */
export async function openShellMenu(page: Page): Promise<void> {
  if (!isPhoneWidth(page)) {
    return;
  }
  const menu = shellPanel(page).getByRole('button', { name: 'Menu', exact: true });
  await expect(menu).toHaveAttribute('aria-expanded', 'false');
  await menu.click();
  await expect(menu).toHaveAttribute('aria-expanded', 'true');
}

/** Asserts the shell shows the user's name, role and "Sign out". At phone width, open the menu first. */
export async function expectShellIdentity(page: Page, name: string, role: string): Promise<void> {
  const panel = shellPanel(page);
  await expect(panel.getByText(name, { exact: true })).toBeVisible();
  await expect(panel.getByText(role, { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Sign out', exact: true })).toBeVisible();
}

/**
 * Signs out the way a person does: "Sign out" in the shell, then "Sign out" in the confirmation dialog.
 * At phone width the menu is opened first. The dialog is a native `<dialog>` outside the side panel.
 */
export async function confirmSignOut(page: Page): Promise<void> {
  await openShellMenu(page);
  await shellPanel(page).getByRole('button', { name: 'Sign out', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign out?' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Sign out', exact: true }).click();
}
