import { existsSync } from 'node:fs';
import { type BrowserContext, type Page, test as base } from '@playwright/test';
import { authFile, consoleUrl } from './helpers/sign-in';
import { SAVED_SESSION_USERS, type SeededUser } from './helpers/users';

/** The names of the users with a saved session, as "A, B and C". */
function savedSessionNames(): string {
  const names = SAVED_SESSION_USERS.map((user) => user.name);
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.slice(-1).join('')}`;
}

/** A signed-in browser context for one role, and its page. */
interface RoleSession {
  readonly context: BrowserContext;
  readonly page: Page;
}

interface Fixtures {
  /**
   * Opens a new browser context for the user, with their saved session, on their console's
   * address. Each role gets its own context. The context inherits the project's viewport
   * and trace settings, and is closed when the test ends.
   */
  as: (user: SeededUser) => Promise<RoleSession>;
}

export const test = base.extend<Fixtures>({
  as: async ({ browser }, use) => {
    const opened: BrowserContext[] = [];
    await use(async (user) => {
      if (!existsSync(authFile(user))) {
        throw new Error(
          `No saved session for ${user.name}: only ${savedSessionNames()} have one (setup-auth). Sign in with signIn() instead.`,
        );
      }
      const context = await browser.newContext({
        baseURL: consoleUrl(user.console),
        storageState: authFile(user),
      });
      opened.push(context);
      return { context, page: await context.newPage() };
    });
    for (const context of opened) {
      await context.close();
    }
  },
});

export { expect } from '@playwright/test';
