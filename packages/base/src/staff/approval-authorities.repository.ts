import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { ApprovalAuthority } from './approval-authority.entity';

/**
 * The approver's authority row in the tenant, or null. A plain read on the
 * given manager, so a caller with no injected repository (a transition guard
 * inside the move's transaction) reads it the same way as the repository.
 */
export function findApprovalAuthority(
  manager: EntityManager,
  tenantId: string,
  staffUserId: string,
): Promise<ApprovalAuthority | null> {
  return manager.getRepository(ApprovalAuthority).findOneBy({ tenantId, staffUserId });
}

/** Read-only: the API's database login has SELECT only on approval_authorities, and authorities change by migration. */
@Injectable()
export class ApprovalAuthoritiesRepository {
  constructor(@InjectRepository(ApprovalAuthority) private readonly authorities: Repository<ApprovalAuthority>) {}

  /** The approver's authority row in the tenant, or null when none is recorded. A plain read: no row lock. */
  findForStaffUser(tenantId: string, staffUserId: string, manager?: EntityManager): Promise<ApprovalAuthority | null> {
    return findApprovalAuthority(manager ?? this.authorities.manager, tenantId, staffUserId);
  }
}
