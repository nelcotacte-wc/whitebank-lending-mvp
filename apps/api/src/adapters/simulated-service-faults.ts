import type { ServiceName } from '@whitebank-lending-mvp/contracts';

/** What a simulated service does when called: answer, fail at once, or never answer. */
export const FAULT_MODES = ['normal', 'outage', 'timeout'] as const;
/** Core banking also has a mode that commits the work and then never answers (simulated-core-banking spec). */
export const CORE_BANKING_FAULT_MODES = [...FAULT_MODES, 'timeout_after_commit'] as const;
export type FaultMode = (typeof CORE_BANKING_FAULT_MODES)[number];

export function isFaultMode(value: string): value is FaultMode {
  return (FAULT_MODES as readonly string[]).includes(value);
}

export function isCoreBankingFaultMode(value: string): value is FaultMode {
  return (CORE_BANKING_FAULT_MODES as readonly string[]).includes(value);
}

export type FaultModes = Readonly<Partial<Record<ServiceName, FaultMode>>>;

const ALL_NORMAL: Record<ServiceName, FaultMode> = {
  credit_bureau: 'normal',
  kyc_aml: 'normal',
  core_banking: 'normal',
  disbursement: 'normal',
  e_signature: 'normal',
};

/** A fault mode that the named service does not have. */
export class FaultModeNotAllowedError extends Error {
  constructor(
    readonly service: ServiceName,
    readonly mode: FaultMode,
  ) {
    super(`Fault mode ${mode} is only available for core_banking, not ${service}`);
    this.name = 'FaultModeNotAllowedError';
  }
}

/** timeout_after_commit means "the work is stored, then no answer": only core banking has stored work to report. */
function assertModeAllowed(service: ServiceName, mode: FaultMode): void {
  if (mode === 'timeout_after_commit' && service !== 'core_banking') {
    throw new FaultModeNotAllowedError(service, mode);
  }
}

/**
 * In-memory fault mode for each simulated service (design D6). Seeded from
 * config at start-up (SIM_CREDIT_BUREAU_MODE, SIM_KYC_AML_MODE,
 * SIM_CORE_BANKING_MODE, SIM_DISBURSEMENT_MODE, SIM_E_SIGNATURE_MODE) and provided by
 * SimulatedServicesModule, so e2e tests take it from the Nest container. A
 * service left out of the seed starts in `normal`. The test hook is `setMode`;
 * no HTTP endpoint changes it yet (AIM-9 adds the admin control).
 */
export class SimulatedServiceFaults {
  private readonly modes: Record<ServiceName, FaultMode>;

  constructor(seed: FaultModes = {}) {
    this.modes = { ...ALL_NORMAL };
    for (const [service, mode] of Object.entries(seed) as [ServiceName, FaultMode | undefined][]) {
      if (mode !== undefined) {
        assertModeAllowed(service, mode);
        this.modes[service] = mode;
      }
    }
  }

  getMode(service: ServiceName): FaultMode {
    return this.modes[service];
  }

  setMode(service: ServiceName, mode: FaultMode): void {
    assertModeAllowed(service, mode);
    this.modes[service] = mode;
  }
}
