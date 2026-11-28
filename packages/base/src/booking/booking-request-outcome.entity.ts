import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** The requests that can find the payout already made by another request. */
export const BookingRequestOutcomeKind = {
  Check: 'check',
  BookingRetry: 'booking_retry',
} as const;
export type BookingRequestOutcomeKind = (typeof BookingRequestOutcomeKind)[keyof typeof BookingRequestOutcomeKind];

/** What the payout inside the request found. */
export const BookingRequestPayoutOutcome = {
  CompletedByAnotherRequest: 'completed_by_another_request',
} as const;
export type BookingRequestPayoutOutcome = (typeof BookingRequestPayoutOutcome)[keyof typeof BookingRequestPayoutOutcome];

/**
 * A check's or booking retry's own result when its payout found the case already
 * disbursed by another request (AIM-7, AIM-8; design D2, D7). Keyed by the
 * request's client key, so a replay can rebuild the original response without a
 * payout attempt the request never recorded. Insert-only.
 */
@Entity({ name: 'booking_request_outcomes' })
export class BookingRequestOutcome {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  /** The client key of the check or booking retry (database UNIQUE). */
  @Column({ name: 'request_key', type: 'uuid' })
  requestKey: string;

  @Column({ name: 'request_kind', type: 'text' })
  requestKind: BookingRequestOutcomeKind;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ name: 'payout_outcome', type: 'text' })
  payoutOutcome: BookingRequestPayoutOutcome;

  /** Always BOOKED (database CHECK): the status the request's own booking left. */
  @Column({ name: 'resulting_status', type: 'text' })
  resultingStatus: 'BOOKED';

  @Column({ name: 'resulting_version', type: 'integer' })
  resultingVersion: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
