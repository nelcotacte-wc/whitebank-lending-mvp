import type { ServiceName } from '@whitebank-lending-mvp/contracts';
import { type FaultMode, SimulatedServiceFaults } from '../../src/adapters/simulated-service-faults';

/** A fault switch that fires the caller's deadline while the mode is being read, then answers `normal`. */
export class AbortingFaults extends SimulatedServiceFaults {
  constructor(private readonly controller: AbortController) {
    super();
  }

  override getMode(_service: ServiceName): FaultMode {
    this.controller.abort(new Error('deadline'));
    return 'normal';
  }
}
