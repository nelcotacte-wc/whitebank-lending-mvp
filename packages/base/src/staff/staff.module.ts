import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ApprovalAuthority } from './approval-authority.entity';
import { StaffUser } from './staff-user.entity';
import { StaffUsersRepository } from './staff-users.repository';

@Module({
  imports: [TypeOrmModule.forFeature([StaffUser, ApprovalAuthority])],
  providers: [StaffUsersRepository],
  exports: [StaffUsersRepository],
})
export class StaffModule {}
