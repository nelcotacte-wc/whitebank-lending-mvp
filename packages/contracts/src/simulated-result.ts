/** What every result of a simulated service carries, so it is never mistaken for a real provider's. */
export interface SimulatedResult {
  readonly simulated: true;
  /** Name of the simulated provider, e.g. "Simulated core banking". */
  readonly provider: string;
  /** Synthetic reference for the record the service holds, e.g. "SIM-LA-000001". */
  readonly reference: string;
}
