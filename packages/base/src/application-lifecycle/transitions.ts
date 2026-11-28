import { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import type { EntityManager } from 'typeorm';
import type { JsonObject } from '../database/json-object';
import type { Application } from '../applications/application.entity';
import {
  bookingCheckedGuard,
  bookingFailedGuard,
  bookingRetryGuard,
  bookingSubmissionGuard,
  payoutGuard,
} from '../booking/booking-guards';
import { offerAcceptanceGuard } from '../offers/offer-acceptance-guard';
import { approvalGuard, declineGuard, returnGuard } from '../referral-review/approver-decision-guard';
import { recommendationGuard } from '../referral-review/recommendation-guard';

/** A signed-in staff member making a move. Both values come from the verified session, never from the client. */
export interface StaffActor {
  readonly type: 'staff';
  readonly userId: string;
  readonly role: Role;
}

/** The platform itself, for automated moves such as the automated decision. */
export interface SystemActor {
  readonly type: 'system';
}

export type LifecycleActor = StaffActor | SystemActor;

/** What a guard sees: the application as stored before the move, and the move being made. */
export interface TransitionGuardContext {
  /** The caller's transaction, so a guard's reads and checks share the move's isolation. */
  readonly manager: EntityManager;
  readonly application: Application;
  readonly actor: LifecycleActor;
  readonly to: ApplicationStatus;
  readonly reason: string;
  readonly changes: JsonObject;
}

/**
 * Optional extra rule for one row (maker-checker, authority limit, override
 * reason). Runs after the table and actor checks and before the UPDATE, inside
 * the caller's transaction. It refuses by throwing a DomainError.
 */
export type TransitionGuard = (context: TransitionGuardContext) => void | Promise<void>;

export interface ApplicationTransition {
  /** `null` is the creation move, "(new)". */
  readonly from: ApplicationStatus | null;
  readonly to: ApplicationStatus;
  /** The staff roles that may make the move, or `'system'` when only the platform may. */
  readonly actor: readonly Role[] | 'system';
  readonly guard?: TransitionGuard;
}

/**
 * The moves allowed in this release (application-lifecycle spec, "The
 * transition table for this release"). A later slice adds its rows here and
 * nowhere else; status columns are never written any other way. The rows that
 * are planned are listed in README.md.
 */
export const APPLICATION_TRANSITIONS: readonly ApplicationTransition[] = [
  { from: null, to: ApplicationStatus.Draft, actor: [Role.LoanOfficer] },
  { from: ApplicationStatus.Draft, to: ApplicationStatus.Submitted, actor: [Role.LoanOfficer] },
  { from: ApplicationStatus.Submitted, to: ApplicationStatus.AutoApproved, actor: 'system' },
  { from: ApplicationStatus.Submitted, to: ApplicationStatus.AutoDeclined, actor: 'system' },
  { from: ApplicationStatus.Submitted, to: ApplicationStatus.Referred, actor: 'system' },
  // AIM-4, AIM-5 and AIM-6 (change aim-4-5-6-recommend-approve-accept, design D1).
  {
    from: ApplicationStatus.Referred,
    to: ApplicationStatus.Recommended,
    actor: [Role.LoanOfficer],
    guard: recommendationGuard,
  },
  { from: ApplicationStatus.Recommended, to: ApplicationStatus.Approved, actor: [Role.Approver], guard: approvalGuard },
  { from: ApplicationStatus.Recommended, to: ApplicationStatus.Declined, actor: [Role.Approver], guard: declineGuard },
  { from: ApplicationStatus.Recommended, to: ApplicationStatus.Referred, actor: [Role.Approver], guard: returnGuard },
  {
    from: ApplicationStatus.AutoApproved,
    to: ApplicationStatus.OfferAccepted,
    actor: [Role.LoanOfficer],
    guard: offerAcceptanceGuard,
  },
  {
    from: ApplicationStatus.Approved,
    to: ApplicationStatus.OfferAccepted,
    actor: [Role.LoanOfficer],
    guard: offerAcceptanceGuard,
  },
  // AIM-7 and AIM-8 (change aim-7-8-booking-and-disbursement, design D1). All are made by staff: the user whose
  // request caused the move, never the system.
  {
    from: ApplicationStatus.OfferAccepted,
    to: ApplicationStatus.BookingPendingCheck,
    actor: [Role.LoanOperations],
    guard: bookingSubmissionGuard,
  },
  {
    from: ApplicationStatus.BookingPendingCheck,
    to: ApplicationStatus.Booked,
    actor: [Role.LoanOperationsSupervisor],
    guard: bookingCheckedGuard,
  },
  {
    from: ApplicationStatus.BookingPendingCheck,
    to: ApplicationStatus.BookingFailed,
    actor: [Role.LoanOperationsSupervisor],
    guard: bookingFailedGuard,
  },
  {
    from: ApplicationStatus.BookingFailed,
    to: ApplicationStatus.Booked,
    actor: [Role.LoanOperations],
    guard: bookingRetryGuard,
  },
  {
    from: ApplicationStatus.Booked,
    to: ApplicationStatus.Disbursed,
    actor: [Role.LoanOperationsSupervisor, Role.LoanOperations],
    guard: payoutGuard,
  },
];

export function findTransition(
  from: ApplicationStatus | null,
  to: ApplicationStatus,
  table: readonly ApplicationTransition[] = APPLICATION_TRANSITIONS,
): ApplicationTransition | undefined {
  return table.find((row) => row.from === from && row.to === to);
}

/** True when the actor is one the row names: a listed staff role, or the system on a system row. */
export function actorMayMakeTransition(transition: ApplicationTransition, actor: LifecycleActor): boolean {
  if (transition.actor === 'system') {
    return actor.type === 'system';
  }
  return actor.type === 'staff' && transition.actor.includes(actor.role);
}
