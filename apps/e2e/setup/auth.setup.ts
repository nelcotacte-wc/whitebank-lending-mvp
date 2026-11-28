import { mkdirSync } from 'node:fs';
import { test } from '@playwright/test';
import { AUTH_DIR, authFile, signInToLanding } from '../helpers/sign-in';
import { SAVED_SESSION_USERS } from '../helpers/users';

// Typing a password: no trace, so no kept trace holds it.
test.use({ trace: 'off' });

for (const user of SAVED_SESSION_USERS) {
  test(`sign in ${user.name} and save the session`, async ({ page }) => {
    mkdirSync(AUTH_DIR, { recursive: true });
    await signInToLanding(page, user);
    await page.context().storageState({ path: authFile(user) });
  });
}
