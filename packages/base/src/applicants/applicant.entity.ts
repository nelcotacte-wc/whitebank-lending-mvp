import { Column, CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';
import type { EmploymentType } from './employment-type';

/** A synthetic applicant. customer_ref always starts with SYN- (database CHECK). */
@Entity({ name: 'applicants' })
export class Applicant {
  @PrimaryColumn({ type: 'uuid' })
  id: string;

  @Column({ name: 'tenant_id', type: 'uuid' })
  tenantId: string;

  @Column({ name: 'customer_ref', type: 'text' })
  customerRef: string;

  @Column({ name: 'full_name', type: 'text' })
  fullName: string;

  /** ISO date, YYYY-MM-DD. */
  @Column({ name: 'date_of_birth', type: 'date' })
  dateOfBirth: string;

  @Column({ name: 'employment_type', type: 'text' })
  employmentType: EmploymentType;

  @Column({ name: 'employer_name', type: 'text', nullable: true })
  employerName: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
