import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Role } from '@whitebank-lending-mvp/core';
import { In, Repository } from 'typeorm';
import { ApprovalAuthority } from './approval-authority.entity';
import { StaffUser } from './staff-user.entity';

/**
 * One row of the explicit-column users query (AIM-35, design D2). Only these fields are ever selected: the
 * password hash and the tenant id are not on it, so they cannot reach the response.
 */
export interface AdminUserRow {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly role: Role;
  readonly isActive: boolean;
  /** numeric(15,2) as the driver returns it: an exact decimal string. Null when the user has no authority row. */
  readonly authorityMaxAmount: string | null;
  readonly authorityGrades: readonly string[] | null;
}

@Injectable()
export class StaffUsersRepository {
  constructor(@InjectRepository(StaffUser) private readonly users: Repository<StaffUser>) {}

  /** For sign-in only: the one query that reads the password hash. */
  findByEmailWithPasswordHash(normalisedEmail: string): Promise<StaffUser | null> {
    return this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('lower(user.email) = :email', { email: normalisedEmail })
      .getOne();
  }

  /**
   * The tenant's staff for the admin console's read-only list (AIM-35, design D2): an explicit column list, so
   * neither the password hash nor the tenant id is selected, left-joined to the approver's authority on the
   * staff user id. Display name ascending, then id, so the order is stable.
   */
  listForAdmin(tenantId: string): Promise<AdminUserRow[]> {
    return this.users
      .createQueryBuilder('user')
      .select('user.id', 'id')
      .addSelect('user.display_name', 'displayName')
      .addSelect('user.email', 'email')
      .addSelect('user.role', 'role')
      .addSelect('user.is_active', 'isActive')
      .addSelect('authority.max_amount', 'authorityMaxAmount')
      .addSelect('authority.grades', 'authorityGrades')
      .leftJoin(ApprovalAuthority, 'authority', 'authority.staff_user_id = user.id')
      .where('user.tenant_id = :tenantId', { tenantId })
      .orderBy('user.display_name', 'ASC')
      .addOrderBy('user.id', 'ASC')
      .getRawMany<AdminUserRow>();
  }

  findByIdInTenant(id: string, tenantId: string): Promise<StaffUser | null> {
    return this.users.findOneBy({ id, tenantId });
  }

  /** Display names by user id, for history and consent rows. Never selects the password hash. */
  async displayNamesByIds(tenantId: string, ids: readonly string[]): Promise<Map<string, string>> {
    if (ids.length === 0) {
      return new Map();
    }
    const users = await this.users.find({
      select: { id: true, displayName: true },
      where: { tenantId, id: In([...new Set(ids)]) },
    });
    return new Map(users.map((user) => [user.id, user.displayName]));
  }

  /** Display names and current roles by user id, for the booking views. Never selects the password hash. */
  async directoryByIds(tenantId: string, ids: readonly string[]): Promise<Map<string, { displayName: string; role: Role }>> {
    if (ids.length === 0) {
      return new Map();
    }
    const users = await this.users.find({
      select: { id: true, displayName: true, role: true },
      where: { tenantId, id: In([...new Set(ids)]) },
    });
    return new Map(users.map((user) => [user.id, { displayName: user.displayName, role: user.role }]));
  }
}
