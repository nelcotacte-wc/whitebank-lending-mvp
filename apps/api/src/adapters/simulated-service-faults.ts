import {
  type FaultMode,
  type ServiceName,
  SIMULATED_SERVICE_FAULT_MODES,
  type SimulatedServiceModeSwitch,
} from '@whitebank-lending-mvp/contracts';

export type { FaultMode };

/** What every simulated service does when called: answer, fail at once, or never answer. Taken from the contracts lists. */
export const FAULT_MODES = SIMULATED_SERVICE_FAULT_MODES.credit_bureau;
/** Core banking also has a mode that commits the work and then never answers (simulated-core-banking spec). */
export const CORE_BANKING_FAULT_MODES = SIMULATED_SERVICE_FAULT_MODES.core_banking;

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
    super(`Fault mode ${mode} is not offered by ${service}`);
    this.name = 'FaultModeNotAllowedError';
  }
}

/** A service offers only the modes the contracts list for it (timeout_after_commit is core banking only: it alone has stored work to report). */
function assertModeAllowed(service: ServiceName, mode: FaultMode): void {
  if (!SIMULATED_SERVICE_FAULT_MODES[service].includes(mode)) {
    throw new FaultModeNotAllowedError(service, mode);
  }
}

/**
 * In-memory fault mode for each simulated service (design D6). Seeded from
 * config at start-up (SIM_CREDIT_BUREAU_MODE, SIM_KYC_AML_MODE,
 * SIM_CORE_BANKING_MODE, SIM_DISBURSEMENT_MODE, SIM_E_SIGNATURE_MODE) and provided by
 * SimulatedServicesModule, so e2e tests take it from the Nest container. A
 * service left out of the seed starts in `normal`. It is also the
 * SimulatedServiceModeSwitch (ADR-006): the admin control changes the live mode
 * through `setMode`, and `startUpMode` keeps the seed so a restart can be
 * compared with the last recorded mode.
 */
export class SimulatedServiceFaults implements SimulatedServiceModeSwitch {
  private readonly modes: Record<ServiceName, FaultMode>;
  /** The seed, never changed by setMode. */
  private readonly seed: Record<ServiceName, FaultMode>;

  constructor(seed: FaultModes = {}) {
    this.modes = { ...ALL_NORMAL };
    for (const [service, mode] of Object.entries(seed) as [ServiceName, FaultMode | undefined][]) {
      if (mode !== undefined) {
        assertModeAllowed(service, mode);
        this.modes[service] = mode;
      }
    }
    this.seed = { ...this.modes };
  }

  getMode(service: ServiceName): FaultMode {
    return this.modes[service];
  }

  // getMode is the adapters' read; currentMode is the SimulatedServiceModeSwitch port's name for the same read.
  currentMode(service: ServiceName): FaultMode {
    return this.getMode(service);
  }

  startUpMode(service: ServiceName): FaultMode {
    return this.seed[service];
  }

  setMode(service: ServiceName, mode: FaultMode): void {
    assertModeAllowed(service, mode);
    this.modes[service] = mode;
  }
}
