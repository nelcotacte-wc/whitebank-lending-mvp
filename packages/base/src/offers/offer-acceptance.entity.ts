import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/**
 * The borrower's acceptance of an offer, recorded by a loan officer with the
 * simulated e-signature (AIM-6). One per application and per offer. Insert-only:
 * the database refuses UPDATE and DELETE, and an acceptance that names another
 * application's offer.
 */
@Entity({ name: 'offer_acceptances' })
export class OfferAcceptance {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ name: 'offer_id', type: 'uuid' })
  offerId: string;

  /** The `documentReference` the e-signature service signed: the offer's id (database CHECK: equal to `offerId`). */
  @Column({ name: 'document_reference', type: 'uuid' })
  documentReference: string;

  /** The `documentFingerprint` the e-signature service signed, exactly as sent (see `offerDocumentFingerprint`). */
  @Column({ name: 'document_fingerprint', type: 'text' })
  documentFingerprint: string;

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedBy: string;

  /** Always true (database CHECK): an acceptance is only stored when the borrower accepted. */
  @Column({ name: 'borrower_accepted', type: 'boolean' })
  borrowerAccepted: true;

  /** "SIM-ES-" followed by 12 upper-case hex characters. */
  @Column({ name: 'signature_reference', type: 'text' })
  signatureReference: string;

  @Column({ name: 'signature_provider', type: 'text' })
  signatureProvider: string;

  @Column({ name: 'signed_at', type: 'timestamptz' })
  signedAt: Date;

  /** Always true: the e-signature is simulated (database CHECK). */
  @Column({ type: 'boolean' })
  simulated: true;

  @Column({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  /** SHA-256 of the canonical request, so a replay can be told from a reused key. */
  @Column({ name: 'request_fingerprint', type: 'text' })
  requestFingerprint: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
