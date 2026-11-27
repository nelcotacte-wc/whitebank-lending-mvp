import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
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
}
