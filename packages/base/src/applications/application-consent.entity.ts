import type { ConsentChannel, ConsentType } from '@whitebank-lending-mvp/core';
import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** One consent given for an application, with the wording version it was given against. Insert-only. */
@Entity({ name: 'application_consents' })
export class ApplicationConsent {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'application_id', type: 'uuid' })
  applicationId: string;

  @Column({ name: 'consent_type', type: 'text' })
  consentType: ConsentType;

  @Column({ name: 'text_version', type: 'text' })
  textVersion: string;

  @Column({ type: 'text' })
  channel: ConsentChannel;

  @Column({ name: 'recorded_by', type: 'uuid' })
  recordedBy: string;

  @CreateDateColumn({ name: 'given_at', type: 'timestamptz' })
  givenAt: Date;
}
