import {
  ApplicationStatus,
  ConcurrentUpdateError,
  RECHECK_SERVICES,
  RecheckNotAvailableError,
  Role,
  type SimulatedServiceKey,
} from '@whitebank-lending-mvp/core';
import type { DecisionRecord } from '../decisioning/decision-record.entity';
import { isReplayableEngineVersion } from '../decisioning/engine/replay';
import { storedServices } from '../decisioning/stored-parts';

// Pure rules for AIM-27 (design D5 step 2). No I/O: the callers load the case
// and its current decision and pass them in. The case page's `actions.recheck`
// and the re-check service's pre-check both ask this file, so the page offers
// exactly what the API would accept.

/** What decides whether a service can be re-checked, besides the case status: its current decision record. */
export type RecheckableRecord = Pick<DecisionRecord, 'serviceResults' | 'engineVersion'>;

/** Whether the record stored the service as unavailable (an outage or a timeout), which is what a re-check replaces. */
export function wasServiceUnavailable(record: Pick<DecisionRecord, 'serviceResults'>, service: SimulatedServiceKey): boolean {
  const { creditBureau, kycAml } = storedServices(record);
  return (service === 'credit_bureau' ? creditBureau : kycAml).status === 'unavailable';
}

/**
 * The services a viewer may re-check now, in the order the case page lists them: none unless the viewer is a
 * loan officer, the case is REFERRED and the record is one this build can decide again (its engine version
 * replays); then each service the current decision recorded as unavailable. A service that answered is never
 * offered: an unverified identity is an answer, not an outage.
 */
export function recheckableServices(input: {
  readonly role: Role;
  readonly status: ApplicationStatus;
  /** The case's current decision: its newest record. */
  readonly current: RecheckableRecord;
}): SimulatedServiceKey[] {
  if (input.role !== Role.LoanOfficer || input.status !== ApplicationStatus.Referred) {
    return [];
  }
  if (!isReplayableEngineVersion(input.current.engineVersion)) {
    return [];
  }
  return RECHECK_SERVICES.filter((service) => wasServiceUnavailable(input.current, service));
}

/**
 * The pre-check of a re-check, in design D5 order (the first failure answers): the case's status, then the
 * version the page was rendered from, then whether the current decision recorded the service as unavailable
 * and this build can decide it again. It reads nothing and writes nothing, so the service can run it before
 * any lock or service call, and again under the lock.
 *
 * @throws RecheckNotAvailableError (409) when the case is not REFERRED, or its current decision did not record
 *   the service as unavailable, or its engine version cannot be decided again.
 * @throws ConcurrentUpdateError (409) when the case's version is not `requestedVersion`.
 */
export function assertRecheckable(input: {
  readonly application: { readonly status: ApplicationStatus; readonly version: number };
  /** The case's current decision: its newest record. */
  readonly current: RecheckableRecord;
  readonly service: SimulatedServiceKey;
  readonly requestedVersion: number;
}): void {
  const { application, current, service, requestedVersion } = input;
  if (application.status !== ApplicationStatus.Referred) {
    throw new RecheckNotAvailableError();
  }
  if (application.version !== requestedVersion) {
    throw new ConcurrentUpdateError();
  }
  if (!isReplayableEngineVersion(current.engineVersion) || !wasServiceUnavailable(current, service)) {
    throw new RecheckNotAvailableError();
  }
}
