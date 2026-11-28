import { join } from 'node:path';
import { type Page } from '@playwright/test';

/**
 * Where key-step screenshots go: `apps/e2e/test-results/evidence/`, a git-ignored folder that
 * sits beside Playwright's own output folders, so a later run does not wipe it.
 */
export const EVIDENCE_DIR = join(import.meta.dirname, '..', 'test-results', 'evidence');

/** Key-step screenshots are kept only in a run that asks for them with E2E_KEY_STEPS=1. */
function keyStepsRequested(): boolean {
  return process.env.E2E_KEY_STEPS === '1';
}

/**
 * Saves a full-page screenshot as `<name>-<width>.png` and returns its path, but only when
 * `E2E_KEY_STEPS=1`. Otherwise it does nothing and returns undefined. Never call it while a
 * typed password is on the page: the sign-in journeys take no key-step screenshots.
 */
export async function screenshotEvidence(page: Page, name: string): Promise<string | undefined> {
  if (!keyStepsRequested()) {
    return undefined;
  }
  const width = page.viewportSize()?.width;
  if (width === undefined) {
    throw new Error('screenshotEvidence needs a page with a viewport size.');
  }
  const path = join(EVIDENCE_DIR, `${name}-${String(width)}.png`);
  await page.screenshot({ path, fullPage: true });
  return path;
}
