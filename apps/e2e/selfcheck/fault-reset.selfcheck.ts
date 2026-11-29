import { expect, test } from '../fixtures';
import { coreBanking, expectAllNormal, expectMode, openSimulatedServices, resetAllToNormal, setMode } from '../helpers/simulation';
import { leo } from '../helpers/users';

// A failure journey leaves every service normal (browser-journeys, "A failure journey leaves every service
// normal"; AIM-10 part 2, design D4). The first test switches core banking and then fails a step on purpose, with
// no `catch` or `finally` of its own, so the only thing that can put the service back is the group's `afterAll`,
// the reset every failure group registers. The second test runs after that group and asserts that the admin console
// shows every service "Normal". It uses Leo Santiago's saved session and types no password.
//
// The titles are the contract with scripts/check-evidence.mjs: it finds each test by the marker
// "deliberate failure (d)" and "failure journey leaves every service normal (e)", and expects (d) to fail on the
// deliberate assertion and (e) to pass. Keep the markers and the script in step. The selfcheck project runs
// these only with E2E_SELFCHECK=1, so a normal run never fails on (d). Spends two mode changes (one switch, one
// reset) of the 10 per minute.

const CORE_CONFIRMATION = 'The simulated core will store each booking but give no answer. A retry with the same key is safe.';

test.describe('a journey that fails with core banking switched', () => {
  test.afterAll(async ({ browser }) => {
    await resetAllToNormal(browser);
  });

  test('deliberate failure (d): a step fails after core banking is switched to Timeout after commit', async ({ as }) => {
    const { page } = await as(leo);
    await openSimulatedServices(page);
    await setMode(page, coreBanking, 'Timeout after commit', CORE_CONFIRMATION);
    await expectMode(page, coreBanking, 'Timeout after commit');

    // This heading never exists, so the test really fails with core banking still switched.
    await expect(page.getByRole('heading', { name: 'A heading that never exists' })).toBeVisible({ timeout: 1000 });
  });
});

test('A failure journey leaves every service normal (e): the admin console shows every service Normal after the failed journey', async ({ as }) => {
  const { page } = await as(leo);

  await openSimulatedServices(page);

  await expectAllNormal(page);
});
