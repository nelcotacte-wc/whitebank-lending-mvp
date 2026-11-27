import { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import {
  actorMayMakeTransition,
  APPLICATION_TRANSITIONS,
  type ApplicationTransition,
  findTransition,
} from './transitions';

describe('transition table (application-lifecycle spec)', () => {
  it('The transition table for this release is exactly the five rows', () => {
    const rows = APPLICATION_TRANSITIONS.map(({ from, to, actor }) => ({ from, to, actor }));

    expect(rows).toEqual([
      { from: null, to: 'DRAFT', actor: ['loan_officer'] },
      { from: 'DRAFT', to: 'SUBMITTED', actor: ['loan_officer'] },
      { from: 'SUBMITTED', to: 'AUTO_APPROVED', actor: 'system' },
      { from: 'SUBMITTED', to: 'AUTO_DECLINED', actor: 'system' },
      { from: 'SUBMITTED', to: 'REFERRED', actor: 'system' },
    ]);
  });

  it('has no guards in this release', () => {
    expect(APPLICATION_TRANSITIONS.filter((row) => row.guard)).toEqual([]);
  });

  it('finds a row by from and to, and nothing for a move that is not listed', () => {
    expect(findTransition(null, ApplicationStatus.Draft)).toBeDefined();
    expect(findTransition(ApplicationStatus.AutoApproved, ApplicationStatus.Booked)).toBeUndefined();
    expect(findTransition(ApplicationStatus.Referred, ApplicationStatus.Recommended)).toBeUndefined();
    expect(findTransition(ApplicationStatus.AutoDeclined, ApplicationStatus.Referred)).toBeUndefined();
  });

  describe('actor check', () => {
    const staffRow: ApplicationTransition = { from: null, to: ApplicationStatus.Draft, actor: [Role.LoanOfficer] };
    const systemRow: ApplicationTransition = {
      from: ApplicationStatus.Submitted,
      to: ApplicationStatus.Referred,
      actor: 'system',
    };
    const staff = (role: Role) => ({ type: 'staff' as const, userId: 'u', role });

    it('allows a listed staff role and refuses other roles', () => {
      expect(actorMayMakeTransition(staffRow, staff(Role.LoanOfficer))).toBe(true);
      expect(actorMayMakeTransition(staffRow, staff(Role.Approver))).toBe(false);
      expect(actorMayMakeTransition(staffRow, staff(Role.TenantAdmin))).toBe(false);
    });

    it('allows only the system on a system row, and never the system on a staff row', () => {
      expect(actorMayMakeTransition(systemRow, { type: 'system' })).toBe(true);
      expect(actorMayMakeTransition(systemRow, staff(Role.LoanOfficer))).toBe(false);
      expect(actorMayMakeTransition(staffRow, { type: 'system' })).toBe(false);
    });
  });
});
