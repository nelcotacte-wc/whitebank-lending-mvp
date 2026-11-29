import type { ServiceName } from './service-unavailable.error';

/** Injection token for the switch that reads and changes a simulated service's fault mode. */
export const SIMULATED_SERVICE_MODE_SWITCH = Symbol('SimulatedServiceModeSwitch');

/**
 * What a simulated service does when called: answer, fail at once, or never
 * answer. Core banking also has `timeout_after_commit`: it stores the work and
 * then never answers (simulated-core-banking spec).
 */
export type FaultMode = 'normal' | 'outage' | 'timeout' | 'timeout_after_commit';

/** The fault modes each simulated service offers. Only core banking has stored work to report after a timeout. */
export const SIMULATED_SERVICE_FAULT_MODES: Readonly<Record<ServiceName, readonly FaultMode[]>> = {
  credit_bureau: ['normal', 'outage', 'timeout'],
  kyc_aml: ['normal', 'outage', 'timeout'],
  core_banking: ['normal', 'outage', 'timeout', 'timeout_after_commit'],
  disbursement: ['normal', 'outage', 'timeout'],
  e_signature: ['normal', 'outage', 'timeout'],
};

/**
 * Reads and changes the live fault mode of each simulated service. The live
 * mode is in memory for the API process; `startUpMode` is the value the
 * service started with (its SIM_*_MODE setting). Implemented by the API's
 * fault holder; consumed by the base module that records changes (ADR-006).
 */
export interface SimulatedServiceModeSwitch {
  currentMode(service: ServiceName): FaultMode;
  startUpMode(service: ServiceName): FaultMode;
  /** Throws when the service does not offer the mode. */
  setMode(service: ServiceName, mode: FaultMode): void;
}
