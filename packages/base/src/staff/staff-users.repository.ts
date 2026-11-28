import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Role } from '@whitebank-lending-mvp/core';
import { In, Repository } from 'typeorm';
import { StaffUser } from './staff-user.entity';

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
