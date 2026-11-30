import {
  SIMULATED_SERVICE_MODE_NAMES,
  SIMULATED_SERVICE_MODE_SERVICE_NAMES,
  type SimulatedServiceModeName,
  type SimulatedServiceModeServiceName,
} from '@whitebank-lending-mvp/core/api';
import { z } from 'zod';

// The words of the "Simulated services" section: mode names, the confirmation sentence for each mode, and what the
// page says when a change was not made (simulated-service-modes spec, design D7). The API decides which modes a
// service allows and whether a change is valid; nothing here decides that.

/** What the Server Action returns: `problem` is the sentence to show next to the service, or null on success. */
export interface SimulatedServiceActionResult {
  readonly problem: string | null;
}

/** The input of the switch action, checked on the server again: Server Actions are public endpoints. */
export const setSimulatedServiceModeInputSchema = z.object({
  service: z.enum(SIMULATED_SERVICE_MODE_SERVICE_NAMES),
  mode: z.enum(SIMULATED_SERVICE_MODE_NAMES),
});

/** A mode in words, as the pill and the choices show it. */
export const MODE_LABELS: Readonly<Record<SimulatedServiceModeName, string>> = {
  normal: 'Normal',
  outage: 'Outage',
  timeout: 'Timeout',
  timeout_after_commit: 'Timeout after commit',
};

/** A service in running text: "Calls to the simulated credit bureau". */
const SERVICE_PHRASES: Readonly<Record<SimulatedServiceModeServiceName, string>> = {
  credit_bureau: 'credit bureau',
  kyc_aml: 'KYC/AML service',
  core_banking: 'core banking',
  disbursement: 'disbursement',
  e_signature: 'e-signature',
};

/** A mode as it reads inside a sentence: "outage", "timeout", "timeout-after-commit". */
function modePhrase(mode: SimulatedServiceModeName): string {
  return MODE_LABELS[mode].toLowerCase().replaceAll(' ', '-');
}

export function servicePhrase(service: SimulatedServiceModeServiceName): string {
  return `simulated ${SERVICE_PHRASES[service]}`;
}

/** "The simulated credit bureau is in outage mode. Switch it back to Normal below." for the warning at the top of the page. */
export function nonNormalWarning(service: SimulatedServiceModeServiceName, mode: SimulatedServiceModeName): string {
  return `The ${servicePhrase(service)} is in ${modePhrase(mode)} mode. Switch it back to Normal below.`;
}

/** What calls to the service will do once the mode is on, one fixed sentence per mode. Null for `normal`: it needs no confirmation. */
export function confirmationText(service: SimulatedServiceModeServiceName, mode: SimulatedServiceModeName): string | null {
  const phrase = servicePhrase(service);
  switch (mode) {
    case 'normal':
      return null;
    case 'outage':
      return service === 'credit_bureau'
        ? `Calls to the ${phrase} will fail at once until you switch it back. New applications will be referred.`
        : `Calls to the ${phrase} will fail at once until you switch it back.`;
    case 'timeout':
      return `Calls to the ${phrase} will get no answer until the service timeout passes.`;
    case 'timeout_after_commit':
      return 'The simulated core will store each booking but give no answer. A retry with the same key is safe.';
  }
}

/** What the card says after a change was made: "The simulated credit bureau is now in outage mode." */
export function modeAppliedText(service: SimulatedServiceModeServiceName, mode: SimulatedServiceModeName): string {
  const phrase = servicePhrase(service);
  return mode === 'normal' ? `The ${phrase} is now normal.` : `The ${phrase} is now in ${modePhrase(mode)} mode.`;
}

export const MODE_NOT_CHANGED = 'The change was not made. Try again.';
export const MODE_CHANGES_NOT_LOADED = 'The recent changes could not be loaded. Reload the page to try again.';
export const START_UP_ACTOR = 'API start-up';
export const NO_MODE_CHANGES = 'No mode changes yet.';
export const NO_SIMULATED_SERVICES = 'No simulated services are available.';
export const SIMULATION_CONTROLS_OFF = 'Simulation controls are off in this environment.';
export const SIMULATION_CONTROLS_OFF_DETAIL =
  'Each simulated service still runs in the mode it was started with, so a fault set at start-up is not shown here.';

/** What the controls are for; shown under the page header whether they are on or off. */
export const SIMULATION_CONTROLS_PURPOSE =
  'These are simulation controls for demos and testing only. They are turned off in production (SIM_CONTROLS_ENABLED).';
