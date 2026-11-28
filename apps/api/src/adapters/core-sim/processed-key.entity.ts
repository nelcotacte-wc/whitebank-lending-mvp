import type { ServiceName } from '@whitebank-lending-mvp/contracts';
import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * The simulated core's ledger of idempotency keys (design D6): "this key was
 * processed, with a request that hashes to this fingerprint, and produced this
 * resource". Immutable.
 */
@Entity({ schema: 'core_sim', name: 'processed_keys' })
export class ProcessedKey {
  @PrimaryColumn({ type: 'text' })
  service: Extract<ServiceName, 'core_banking' | 'disbursement'>;

  @PrimaryColumn({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @PrimaryColumn({ name: 'idempotency_key', type: 'uuid' })
  idempotencyKey: string;

  /** SHA-256 of the canonical request, 64 hex characters. */
  @Column({ name: 'request_fingerprint', type: 'text' })
  requestFingerprint: string;

  /** The account number or disbursement reference the key produced. */
  @Column({ name: 'resource_reference', type: 'text' })
  resourceReference: string;

  @Column({ name: 'processed_at', type: 'timestamptz' })
  processedAt: Date;
}
