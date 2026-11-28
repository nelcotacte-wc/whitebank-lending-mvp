import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * The supervisor's check of a booking (AIM-7; design D2, D4). One per booking.
 * Insert-only: the database refuses UPDATE and DELETE, and a check by the
 * booking's maker.
 */
@Entity({ name: 'booking_checks' })
export class BookingCheck {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'booking_id', type: 'uuid' })
  bookingId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ name: 'checker_id', type: 'uuid' })
  checkerId: string;

  /** The client's key for the check request. */
  @Column({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  @Column({ name: 'request_fingerprint', type: 'text' })
  requestFingerprint: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
