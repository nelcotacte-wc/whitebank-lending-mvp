import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * The booking of one application: the maker's submission of an accepted offer
 * with a synthetic payout destination (AIM-7; design D2). One per application.
 * Insert-only: the database refuses UPDATE and DELETE, a second booking for the
 * application, a booking of another application's offer, and a reused key.
 */
@Entity({ name: 'bookings' })
export class Booking {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  /** The case's accepted offer. */
  @Column({ name: 'offer_id', type: 'uuid' })
  offerId: string;

  /** The staff user who submitted the booking; never the one who checks it (database trigger). */
  @Column({ name: 'maker_id', type: 'uuid' })
  makerId: string;

  /** A synthetic settlement account of 10 to 16 digits (database CHECK). */
  @Column({ name: 'destination_account', type: 'text' })
  destinationAccount: string;

  /** Server key B: sent to the core on every attempt, so the core replays one account. */
  @Column({ name: 'booking_key', type: 'uuid' })
  bookingKey: string;

  /** Server key D: sent to the payout service on every attempt, so it replays one payout. */
  @Column({ name: 'disbursement_key', type: 'uuid' })
  disbursementKey: string;

  /** The client's key for the submit request. */
  @Column({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  /** SHA-256 of the canonical request, so a replay can be told from a reused key. */
  @Column({ name: 'request_fingerprint', type: 'text' })
  requestFingerprint: string;

  /** The case version the submit left, so a replay answers exactly as the original did. */
  @Column({ name: 'resulting_version', type: 'integer' })
  resultingVersion: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
