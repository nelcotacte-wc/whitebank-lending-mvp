import { existsSync, readdirSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { ramonCruz } from '../fixtures/applicants';
import { submitApplication } from '../helpers/application';
import { section } from '../helpers/case-page';
import { EVIDENCE_DIR, screenshotEvidence } from '../helpers/evidence';
import { authFile } from '../helpers/sign-in';
import { paolo } from '../helpers/users';
import { DESKTOP_VIEWPORT } from '../viewports';

// Paolo Tan's saved session, no sign-in. The journey submits Ramon Cruz, who is auto-declined
// (not open), so it repeats on any stack. `check-evidence.mjs` finds this test by the marker
// "key-step screenshots only on request" in the title.
test.use({ storageState: authFile(paolo) });

const STEP = 'selfcheck-key-step-ramon-cruz';

/** The files this test owns in the evidence folder. Other files there belong to other runs. */
function ownFiles(): string[] {
  return existsSync(EVIDENCE_DIR) ? readdirSync(EVIDENCE_DIR).filter((name) => name.startsWith(STEP)) : [];
}

test('key-step screenshots only on request: kept with E2E_KEY_STEPS=1 and not without it', async ({ page }) => {
  const requested = process.env.E2E_KEY_STEPS;
  const expectedName = `${STEP}-${String(DESKTOP_VIEWPORT.width)}.png`;
  // A file left by an earlier run would make the "not kept" half meaningless.
  rmSync(join(EVIDENCE_DIR, expectedName), { force: true });

  try {
    await submitApplication(page, ramonCruz);
    await expect(section(page, 'Decision outcome').getByRole('heading', { level: 2 })).toHaveText('Auto-declined');

    // Without the request: the helper does nothing.
    delete process.env.E2E_KEY_STEPS;
    expect(await screenshotEvidence(page, STEP)).toBeUndefined();
    expect(ownFiles()).toEqual([]);

    // With the request: the named file is kept in the evidence folder.
    process.env.E2E_KEY_STEPS = '1';
    const path = await screenshotEvidence(page, STEP);
    expect(path).toBeDefined();
    expect(basename(path ?? '')).toBe(expectedName);
    expect(dirname(path ?? '')).toBe(EVIDENCE_DIR);
    expect(existsSync(path ?? '')).toBe(true);
    expect(statSync(path ?? '').size).toBeGreaterThan(0);
    expect(ownFiles()).toEqual([expectedName]);
  } finally {
    if (requested === undefined) {
      delete process.env.E2E_KEY_STEPS;
    } else {
      process.env.E2E_KEY_STEPS = requested;
    }
    // Leave nothing behind: a later `check-evidence.mjs e2e` must see no file it did not expect.
    rmSync(join(EVIDENCE_DIR, expectedName), { force: true });
  }
});
