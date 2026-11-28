import {
  type ApplicationStatus,
  type BookingAttemptKind,
  type BookingAttemptOutcome,
  type BookingAttemptRequestKind,
  type MoneyDecimal,
  numericTransformer,
  type ServiceUnavailableCause,
} from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** The statuses an attempt can leave the case in; a failed attempt may make no move (database CHECK). */
export type BookingAttemptStatus = Extract<ApplicationStatus, 'BOOKED' | 'BOOKING_FAILED' | 'DISBURSED'>;

/**
 * One call to the simulated core (`book`) or the simulated payout service
 * (`disburse`) for a booking (AIM-7, AIM-8; design D2, D7). Insert-only: the
 * database refuses UPDATE and DELETE, a second successful book attempt, a second
 * successful payout, and a payout attempt before a successful book attempt.
 *
 * Only the columns an outcome explains are set (database CHECK): `unavailable`
 * has a cause, `rejected` a code, `mismatch` the differing fields.
 */
@Entity({ name: 'booking_attempts' })
export class BookingAttempt {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  /** 1, 2, 3 ... per booking, across both kinds (database UNIQUE with the booking). */
  @Column({ type: 'integer' })
  sequence: number;

  @Column({ type: 'text' })
  kind: BookingAttemptKind;

  /** The staff user whose request made the attempt. */
  @Column({ name: 'triggered_by', type: 'uuid' })
  triggeredBy: string;

  @Column({ name: 'request_kind', type: 'text' })
  requestKind: BookingAttemptRequestKind;

  /** The client key of the request that made the attempt (database UNIQUE with the kind). */
  @Column({ name: 'request_key', type: 'uuid' })
  requestKey: string;

  @Column({ name: 'request_fingerprint', type: 'text' })
  requestFingerprint: string;

  @Column({ type: 'text' })
  outcome: BookingAttemptOutcome;

  /** Set for `unavailable`. */
  @Column({ name: 'unavailable_cause', type: 'text', nullable: true })
  unavailableCause: ServiceUnavailableCause | null;

  /** Set for `rejected`: the service's code, for example "ALREADY_BOOKED". */
  @Column({ name: 'rejection_code', type: 'text', nullable: true })
  rejectionCode: string | null;

  /** Set for `mismatch`: the differing fields, as `MismatchField` keys. */
  @Column({ name: 'mismatch_fields', type: 'text', array: true, nullable: true })
  mismatchFields: string[] | null;

  /** The loan account number the core returned or named, when it did. */
  @Column({ name: 'loan_account_number', type: 'text', nullable: true })
  loanAccountNumber: string | null;

  /** A copy of the core's fee, so every retry sends the identical payout request. */
  @Column({ name: 'processing_fee', type: 'numeric', precision: 15, scale: 2, nullable: true, transformer: numericTransformer(2) })
  processingFee: MoneyDecimal | null;

  /** Account principal minus the fee: the amount the payout sends. */
  @Column({ name: 'net_amount', type: 'numeric', precision: 15, scale: 2, nullable: true, transformer: numericTransformer(2) })
  netAmount: MoneyDecimal | null;

  /** The payout service's reference, on a payout it made. */
  @Column({ name: 'disbursement_reference', type: 'text', nullable: true })
  disbursementReference: string | null;

  /** The amount the payout service paid, as it answered. */
  @Column({ name: 'disbursed_amount', type: 'numeric', precision: 15, scale: 2, nullable: true, transformer: numericTransformer(2) })
  disbursedAmount: MoneyDecimal | null;

  /** What the attempt's transaction left the case in; unchanged when a failed attempt makes no move. */
  @Column({ name: 'resulting_status', type: 'text' })
  resultingStatus: BookingAttemptStatus;

  @Column({ name: 'resulting_version', type: 'integer' })
  resultingVersion: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
