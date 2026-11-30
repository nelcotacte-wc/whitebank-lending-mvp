import { type Browser, expect, type Locator, type Page, test } from '@playwright/test';
import { confirmButton, mainArea, openDialog, waitUntilHydrated } from './main-area';
import { authFile, consoleUrl } from './sign-in';
import { leo } from './users';

// The admin console's "Simulated services" section, driven as Leo Santiago (AIM-10 part 2, design D4). The
// browser suite never calls the API: modes are switched, read and reset on this page only. Controls are found
// inside `main` by role and accessible name; the pill that shows a mode has no role, so it is reached through
// its `data-tone` attribute, inside the service's own card (MISSING HOOK: a role or test id on the mode pill).
//
// Modes apply to the whole stack and are limited to 10 changes per minute per administrator
// (simulated-service-modes), so a journey makes only the changes it needs and every one of them is reset.

/** A simulated service as the console names it and the sentences refer to it. */
export interface SimulatedService {
  /** The card's name, for example "Simulated core banking". */
  readonly name: string;
  /** The service in running text, for example "simulated core banking" ("Mode for the simulated core banking"). */
  readonly phrase: string;
}

export const creditBureau: SimulatedService = { name: 'Simulated Credit Bureau', phrase: 'simulated credit bureau' };
export const kycAml: SimulatedService = { name: 'Simulated KYC/AML Service', phrase: 'simulated KYC/AML service' };
export const eSignature: SimulatedService = { name: 'Simulated e-signature', phrase: 'simulated e-signature' };
export const coreBanking: SimulatedService = { name: 'Simulated core banking', phrase: 'simulated core banking' };
export const disbursement: SimulatedService = { name: 'Simulated disbursement', phrase: 'simulated disbursement' };

/** The five simulated services. */
export const ALL_SERVICES: readonly SimulatedService[] = [creditBureau, kycAml, eSignature, coreBanking, disbursement];

/** A mode as the control words it. "Normal" asks for no confirmation; every other mode does. */
export type Mode = 'Normal' | 'Outage' | 'Timeout' | 'Timeout after commit';
export type FaultMode = Exclude<Mode, 'Normal'>;

const NORMAL = 'Normal' as const;
const SECTION = 'Simulated services';
const WARNING_HEADING = 'Simulated services are not working normally.';

/** The mode as it reads inside the console's sentences: "outage", "timeout", "timeout-after-commit". */
function modeInSentence(mode: FaultMode): string {
  return mode.toLowerCase().replaceAll(' ', '-');
}

/** The "Simulated services" section of the Simulated services page. */
export function simulatedServices(page: Page): Locator {
  return mainArea(page).getByRole('region', { name: SECTION, exact: true });
}

/** One service's card: a group named after the service. */
export function serviceCard(page: Page, service: SimulatedService): Locator {
  return simulatedServices(page).getByRole('group', { name: service.name, exact: true });
}

/** The service's mode pill, inside its card. The pill has no role, so `data-tone` is the stable way to reach it. */
export function modePill(page: Page, service: SimulatedService): Locator {
  return serviceCard(page, service).locator('[data-tone]');
}

/** The "Recent mode changes" region. */
export function recentChanges(page: Page): Locator {
  return simulatedServices(page).getByRole('region', { name: 'Recent mode changes', exact: true });
}

/** The mode control of a service: the select labelled "Mode for the simulated <service>". */
export function modeControl(page: Page, service: SimulatedService): Locator {
  return serviceCard(page, service).getByLabel(`Mode for the ${service.phrase}`, { exact: true });
}

/** The service's "Apply" button. Its name continues with "to the simulated <service>" for a screen reader. */
export function applyButton(page: Page, service: SimulatedService): Locator {
  return serviceCard(page, service).getByRole('button', { name: `Apply to the ${service.phrase}`, exact: true });
}

/** Opens the admin console's root address (the Simulated services page) and waits for the "Simulated services" section. */
export async function openSimulatedServices(page: Page): Promise<void> {
  await page.goto('/');
  await expect(simulatedServices(page)).toBeVisible();
}

/** The warning at the top of the page: a status that opens "Simulated services are not working normally.". */
export function modeWarning(page: Page): Locator {
  return mainArea(page).getByRole('status').filter({ hasText: WARNING_HEADING });
}

/** Asserts the top of the page shows no warning that a simulated service is not working normally. */
export async function expectNoWarning(page: Page): Promise<void> {
  await expect(modeWarning(page)).toHaveCount(0);
}

/**
 * Asserts the warning at the top of the page is shown, and that it lists exactly these services in these modes,
 * each in its own sentence ("The simulated core banking is in timeout-after-commit mode. Switch it back to Normal
 * below."). The sentence is the console's own wording: the specs only say the warning "names" the service.
 */
export async function expectWarningNames(page: Page, expected: readonly { readonly service: SimulatedService; readonly mode: FaultMode }[]): Promise<void> {
  const warning = modeWarning(page);
  await expect(warning).toHaveCount(1);
  await expect(warning.getByText(WARNING_HEADING, { exact: true })).toBeVisible();
  const items = warning.getByRole('listitem');
  await expect(items).toHaveCount(expected.length);
  for (const { service, mode } of expected) {
    const sentence = `The ${service.phrase} is in ${modeInSentence(mode)} mode. Switch it back to Normal below.`;
    await expect(items.filter({ hasText: sentence })).toHaveCount(1);
    await expect(items.getByText(sentence, { exact: true })).toBeVisible();
  }
}

/** Asserts a service's card shows its "Simulated" label and this mode in its pill. */
export async function expectMode(page: Page, service: SimulatedService, mode: Mode): Promise<void> {
  const card = serviceCard(page, service);
  await expect(card).toBeVisible();
  await expect(card.getByText('Simulated', { exact: true })).toBeVisible();
  const pill = modePill(page, service);
  await expect(pill).toHaveText(mode);
  await expect(pill).toHaveAttribute('data-tone', mode === NORMAL ? 'neutral' : 'attention');
}

/**
 * The "Admin console on a fresh e2e stack" check, and the check after any reset: the five services are listed,
 * each with its "Simulated" label and the mode "Normal", and the top of the page shows no warning. Open the
 * admin console first.
 */
export async function expectAllNormal(page: Page): Promise<void> {
  await expect(simulatedServices(page).getByRole('group')).toHaveCount(ALL_SERVICES.length);
  for (const service of ALL_SERVICES) {
    await expectMode(page, service, NORMAL);
  }
  await expectNoWarning(page);
}

/**
 * Chooses the mode in the service's control, without applying it, and asserts the control holds it. First waits
 * until React has taken over the service's card (`waitUntilHydrated`), so a chosen mode is not wiped when it does.
 * MISSING HOOK: the card (apps/admin, frontend-dev lane) could set a `data-ready` attribute once hydrated.
 */
export async function chooseMode(page: Page, service: SimulatedService, mode: Mode): Promise<void> {
  await waitUntilHydrated(page, serviceCard(page, service));
  const control = modeControl(page, service);
  await control.selectOption({ label: mode });
  await expect(control.locator('option:checked')).toHaveText(mode);
}

/** What the card says once a change was made: "The simulated core banking is now in timeout-after-commit mode." */
function appliedSentence(service: SimulatedService, mode: Mode): string {
  return mode === NORMAL ? `The ${service.phrase} is now normal.` : `The ${service.phrase} is now in ${modeInSentence(mode)} mode.`;
}

/** Asserts the open confirmation shows this sentence in full, and returns the dialog. */
async function expectSwitchConfirmation(page: Page, sentence: string): Promise<Locator> {
  const dialog = openDialog(page);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(sentence, { exact: true })).toBeVisible();
  return dialog;
}

/**
 * Switches a service to "Normal" as Leo Santiago on the open admin console. Switching back asks for no
 * confirmation: the call fails if a dialog opens. Waits for the card's status line and the pill.
 */
export async function setMode(page: Page, service: SimulatedService, mode: 'Normal'): Promise<void>;
/**
 * Switches a service to a fault mode. The mode asks for a confirmation, which must show `confirmation` in full
 * (the sentence the journey takes from the spec), and is confirmed. Waits for the card's status line and the pill.
 */
export async function setMode(page: Page, service: SimulatedService, mode: FaultMode, confirmation: string): Promise<void>;
export async function setMode(page: Page, service: SimulatedService, mode: Mode, confirmation?: string): Promise<void> {
  await chooseMode(page, service, mode);
  await expect(applyButton(page, service)).toBeEnabled();
  await applyButton(page, service).click();

  if (mode === NORMAL) {
    // No confirmation: the change is sent at once, so no dialog is ever open.
    await expect(openDialog(page)).toHaveCount(0);
  } else {
    if (confirmation === undefined) {
      throw new Error(`Switching the ${service.phrase} to ${mode} asks for a confirmation: pass the sentence it shows.`);
    }
    const dialog = await expectSwitchConfirmation(page, confirmation);
    await confirmButton(dialog).click();
  }

  // The result is the card's own status line. A refusal (for example the 10-a-minute limit) is the card's alert,
  // and ends the journey with its words rather than a timeout.
  const card = serviceCard(page, service);
  const applied = card.getByRole('status').filter({ hasText: appliedSentence(service, mode) });
  const refused = card.getByRole('alert');
  await expect(applied.or(refused)).toBeVisible();
  if (await refused.isVisible()) {
    throw new Error(`The ${service.name} was not switched to ${mode}: the card says "${(await refused.innerText()).trim()}".`);
  }
  await expect(applied).toHaveText(appliedSentence(service, mode));
  await expectMode(page, service, mode);
}

/** The mode the service's pill shows right now. */
async function shownMode(page: Page, service: SimulatedService): Promise<string> {
  const pill = modePill(page, service);
  await expect(pill).toBeVisible();
  return (await pill.innerText()).trim();
}

/**
 * Sets the service back to "Normal" if it is not, and does nothing when it already is (so it spends no mode
 * change). Reloads first, so the pill shows the mode in force now and not the one the page was rendered with.
 */
async function restoreNormal(page: Page, service: SimulatedService): Promise<void> {
  await openSimulatedServices(page);
  if ((await shownMode(page, service)) !== NORMAL) {
    await setMode(page, service, NORMAL);
  }
}

/**
 * The one mode-reset pattern of a failure step: runs `step` and returns its result. If the step throws, the
 * service is set back to "Normal" on the admin page the journey has open, and the step's own error is rethrown.
 * A failed restore never masks that error and is never swallowed: its message is added to the test's annotations
 * (`mode-restore-failed`), and the group's `afterAll` (`resetAllToNormal`) still tries again.
 *
 * A step that must leave the service switched for the next step (core banking after "Timeout after commit") uses
 * this too: on success nothing is restored, so the switch carries over by design.
 */
export async function restoreNormalIfStepFails<T>(page: Page, service: SimulatedService, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    await restoreNormal(page, service).catch((restoreError: unknown) => {
      const message = restoreError instanceof Error ? restoreError.message : String(restoreError);
      test.info().annotations.push({
        type: 'mode-restore-failed',
        description: `The ${service.name} could not be set back to Normal after a failed step: ${message}`,
      });
    });
    throw error;
  }
}

/**
 * The reset every failure group runs in `test.afterAll` (design D4): opens the admin console in a fresh context with
 * Leo Santiago's saved session and sets every service that is not "Normal" back to "Normal", which needs no
 * confirmation. Spends one mode change per service left non-normal and none otherwise. Asserts afterwards that every
 * service reads "Normal" with no warning, so a reset that did not work fails the group instead of leaking a fault.
 */
export async function resetAllToNormal(browser: Browser): Promise<void> {
  const context = await browser.newContext({ baseURL: consoleUrl(leo.console), storageState: authFile(leo) });
  try {
    const page = await context.newPage();
    await openSimulatedServices(page);
    for (const service of ALL_SERVICES) {
      if ((await shownMode(page, service)) !== NORMAL) {
        await setMode(page, service, NORMAL);
      }
    }
    await openSimulatedServices(page);
    await expectAllNormal(page);
  } finally {
    await context.close();
  }
}
