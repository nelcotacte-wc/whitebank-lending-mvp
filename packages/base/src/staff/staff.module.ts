import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalAuthoritiesRepository } from './approval-authorities.repository';
import { ApprovalAuthority } from './approval-authority.entity';
import { StaffUser } from './staff-user.entity';
import { StaffUsersRepository } from './staff-users.repository';

@Module({
  imports: [TypeOrmModule.forFeature([StaffUser, ApprovalAuthority])],
  providers: [StaffUsersRepository, ApprovalAuthoritiesRepository],
  exports: [StaffUsersRepository, ApprovalAuthoritiesRepository],
})
export class StaffModule {}
