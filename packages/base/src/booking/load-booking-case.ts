import {
  type ApplicationStatus,
  ConcurrentUpdateError,
  InvalidStatusTransitionError,
  NotFoundError,
  type Principal,
  type Role,
  RoleNotAllowedError,
} from '@whitebank-lending-mvp/core';
import type { Application } from '../applications/application.entity';
import type { ApplicationsRepository } from '../applications/applications.repository';
import { caseOutsideViewDetail, isInCaseView } from '../applications/case-views';

/** Who may act on a case, and the status it must be in; `to` is the status the action would have moved it to, named when the status is wrong. */
export interface BookingCaseRule {
  readonly role: Role;
  readonly status: ApplicationStatus;
  readonly to: ApplicationStatus;
}

/** The caller, the case they name, and the version of it the page was rendered from. */
export interface BookingCaseRequest {
  readonly principal: Principal;
  readonly applicationId: string;
  readonly version: number;
}

/**
 * The case a booking action acts on, only if the caller holds the rule's role and may see the case, it is still at
 * the version the page was rendered from, and it is in the rule's status. Every pre-check in the booking actions
 * refuses in this order, and nothing is sent to a service before it passes (design D3: version before status).
 *
 * @throws RoleNotAllowedError (403) when the caller does not hold the role, or the case is outside their view.
 * @throws NotFoundError (404) for an unknown case or one in another tenant.
 * @throws ConcurrentUpdateError (409) when the case version is not `request.version`.
 * @throws InvalidStatusTransitionError (409) when the case is at the current version but not in the rule's status.
 */
export async function loadBookingCase(
  applications: ApplicationsRepository,
  request: BookingCaseRequest,
  rule: BookingCaseRule,
): Promise<Application> {
  const { principal } = request;
  if (principal.role !== rule.role) {
    throw new RoleNotAllowedError(principal.role);
  }
  const application = await applications.findByIdInTenant(request.applicationId, principal.tenantId);
  if (!application) {
    throw new NotFoundError();
  }
  if (!isInCaseView(principal.role, application.status)) {
    throw new RoleNotAllowedError(principal.role, caseOutsideViewDetail(principal.role));
  }
  if (application.version !== request.version) {
    throw new ConcurrentUpdateError();
  }
  if (application.status !== rule.status) {
    throw new InvalidStatusTransitionError(application.status, rule.to);
  }
  return application;
}
