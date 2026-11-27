import type { ServiceName } from '@whitebank-lending-mvp/contracts';

/** What a simulated service does when called: answer, fail at once, or never answer. */
export const FAULT_MODES = ['normal', 'outage', 'timeout'] as const;
export type FaultMode = (typeof FAULT_MODES)[number];

export function isFaultMode(value: string): value is FaultMode {
  return (FAULT_MODES as readonly string[]).includes(value);
}

export type FaultModes = Readonly<Record<ServiceName, FaultMode>>;

/**
 * In-memory fault mode for each simulated service (design D6). Seeded from
 * config at start-up (SIM_CREDIT_BUREAU_MODE, SIM_KYC_AML_MODE) and provided by
 * SimulatedServicesModule, so e2e tests take it from the Nest container. The
 * test hook is `setMode`; no HTTP endpoint changes it in this slice (AIM-9 adds
 * the admin control).
 */
export class SimulatedServiceFaults {
  private readonly modes: Record<ServiceName, FaultMode>;

  constructor(seed: FaultModes = { credit_bureau: 'normal', kyc_aml: 'normal' }) {
    this.modes = { ...seed };
  }

  getMode(service: ServiceName): FaultMode {
    return this.modes[service];
  }

  setMode(service: ServiceName, mode: FaultMode): void {
    this.modes[service] = mode;
  }
}
