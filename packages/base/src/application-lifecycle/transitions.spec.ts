import { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import { offerAcceptanceGuard } from '../offers/offer-acceptance-guard';
import {
  actorMayMakeTransition,
  APPLICATION_TRANSITIONS,
  type ApplicationTransition,
  findTransition,
} from './transitions';

describe('transition table (application-lifecycle spec)', () => {
  it('The transition table for this release is exactly the eleven rows', () => {
    const rows = APPLICATION_TRANSITIONS.map(({ from, to, actor }) => ({ from, to, actor }));

    expect(rows).toEqual([
      { from: null, to: 'DRAFT', actor: ['loan_officer'] },
      { from: 'DRAFT', to: 'SUBMITTED', actor: ['loan_officer'] },
      { from: 'SUBMITTED', to: 'AUTO_APPROVED', actor: 'system' },
      { from: 'SUBMITTED', to: 'AUTO_DECLINED', actor: 'system' },
      { from: 'SUBMITTED', to: 'REFERRED', actor: 'system' },
      { from: 'REFERRED', to: 'RECOMMENDED', actor: ['loan_officer'] },
      { from: 'RECOMMENDED', to: 'APPROVED', actor: ['approver'] },
      { from: 'RECOMMENDED', to: 'DECLINED', actor: ['approver'] },
      { from: 'RECOMMENDED', to: 'REFERRED', actor: ['approver'] },
      { from: 'AUTO_APPROVED', to: 'OFFER_ACCEPTED', actor: ['loan_officer'] },
      { from: 'APPROVED', to: 'OFFER_ACCEPTED', actor: ['loan_officer'] },
    ]);
  });

  it('has a guard hook on each of the six moves added by AIM-4, AIM-5 and AIM-6 and none on the first five', () => {
    expect(APPLICATION_TRANSITIONS.slice(0, 5).filter((row) => row.guard)).toEqual([]);
    const added = APPLICATION_TRANSITIONS.slice(5);
    expect(added).toHaveLength(6);
    for (const row of added) {
      expect(row.guard).toEqual(expect.any(Function));
    }
  });

  it.each([ApplicationStatus.AutoApproved, ApplicationStatus.Approved])(
    'guards the move out of %s to OFFER_ACCEPTED with the offer-acceptance guard',
    (from) => {
      expect(findTransition(from, ApplicationStatus.OfferAccepted)?.guard).toBe(offerAcceptanceGuard);
    },
  );

  it('has no row for a move the spec does not list', () => {
    expect(findTransition(ApplicationStatus.Referred, ApplicationStatus.Approved)).toBeUndefined();
    expect(findTransition(ApplicationStatus.Referred, ApplicationStatus.OfferAccepted)).toBeUndefined();
    expect(findTransition(ApplicationStatus.Declined, ApplicationStatus.Approved)).toBeUndefined();
    expect(findTransition(ApplicationStatus.OfferAccepted, ApplicationStatus.BookingPendingCheck)).toBeUndefined();
  });

  it('finds a row by from and to, and nothing for a move that is not listed', () => {
    expect(findTransition(null, ApplicationStatus.Draft)).toBeDefined();
    expect(findTransition(ApplicationStatus.AutoApproved, ApplicationStatus.Booked)).toBeUndefined();
    expect(findTransition(ApplicationStatus.Referred, ApplicationStatus.Recommended)).toBeDefined();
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
