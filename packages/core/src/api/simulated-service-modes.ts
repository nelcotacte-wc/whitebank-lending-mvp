import type { Role } from './roles';

// Framework-free response types for the admin console's simulated-service mode
// switch (AIM-9, design D4; ADR-006). The API and the admin console both import
// them. This package does not depend on packages/contracts, so the service and
// mode names are lists that match contracts' ServiceName and FaultMode; the
// API's own types keep the two in step.

/** The simulated external services whose mode an administrator can switch, in the console's order. */
export const SIMULATED_SERVICE_MODE_SERVICE_NAMES = ['credit_bureau', 'kyc_aml', 'e_signature', 'core_banking', 'disbursement'] as const;
export type SimulatedServiceModeServiceName = (typeof SIMULATED_SERVICE_MODE_SERVICE_NAMES)[number];

/** What a simulated service does when called. `timeout_after_commit` is core banking only. */
export const SIMULATED_SERVICE_MODE_NAMES = ['normal', 'outage', 'timeout', 'timeout_after_commit'] as const;
export type SimulatedServiceModeName = (typeof SIMULATED_SERVICE_MODE_NAMES)[number];

/** Who made a change: a tenant administrator, or the API itself when a restart reset the mode. */
export const SIMULATED_SERVICE_MODE_CHANGE_SOURCES = ['tenant_admin', 'start_up'] as const;
export type SimulatedServiceModeChangeSource = (typeof SIMULATED_SERVICE_MODE_CHANGE_SOURCES)[number];

export function isSimulatedServiceModeServiceName(value: unknown): value is SimulatedServiceModeServiceName {
  return typeof value === 'string' && (SIMULATED_SERVICE_MODE_SERVICE_NAMES as readonly string[]).includes(value);
}

export function isSimulatedServiceModeName(value: unknown): value is SimulatedServiceModeName {
  return typeof value === 'string' && (SIMULATED_SERVICE_MODE_NAMES as readonly string[]).includes(value);
}

/** PUT /api/v1/admin/simulated-services/:service/mode request body. */
export interface ChangeSimulatedServiceModeRequest {
  readonly mode: SimulatedServiceModeName;
}

/** One recorded mode change (GET /api/v1/admin/simulated-services/mode-changes). */
export interface SimulatedServiceModeChangeView {
  readonly id: string;
  readonly service: SimulatedServiceModeServiceName;
  readonly fromMode: SimulatedServiceModeName;
  readonly toMode: SimulatedServiceModeName;
  readonly source: SimulatedServiceModeChangeSource;
  /** ISO 8601 instant. */
  readonly changedAt: string;
  /** Null when the API itself made the change (source `start_up`). */
  readonly changedBy: {
    readonly userId: string;
    readonly displayName: string;
    readonly role: Role;
  } | null;
}

/** One simulated service and its live mode. Always labelled simulated. */
export interface SimulatedServiceModeView {
  readonly service: SimulatedServiceModeServiceName;
  /** Name of the simulated provider, as the adapters use it. */
  readonly name: string;
  readonly simulated: true;
  readonly mode: SimulatedServiceModeName;
  /** The mode the service has after an API restart (its SIM_*_MODE setting). */
  readonly startUpMode: SimulatedServiceModeName;
  /** The modes this service offers. */
  readonly allowedModes: readonly SimulatedServiceModeName[];
  /** The caller's tenant's newest change for this service, or null. */
  readonly lastChange: SimulatedServiceModeChangeView | null;
}

/** GET /api/v1/admin/simulated-services response body. */
export interface SimulatedServiceModesView {
  readonly services: readonly SimulatedServiceModeView[];
}

/** GET /api/v1/admin/simulated-services/mode-changes response body: the caller's tenant's changes, newest first. */
export interface SimulatedServiceModeChangesView {
  readonly changes: readonly SimulatedServiceModeChangeView[];
}

/** Messages the API shows for the mode switch, defined once. */
export const SIMULATED_SERVICE_MODE_MESSAGES = {
  /** 429: the administrator reached the limit. Says how long to wait; the admin card adds that the change was not made. */
  tooManyChanges: (retryAfterSeconds: number): string =>
    `Too many mode changes. Wait ${retryAfterSeconds} ${retryAfterSeconds === 1 ? 'second' : 'seconds'} before trying again.`,
} as const;
