import { ApplicationStatus, Role } from '@whitebank-lending-mvp/core';
import {
  bookingCheckedGuard,
  bookingFailedGuard,
  bookingRetryGuard,
  bookingSubmissionGuard,
  payoutGuard,
} from '../booking/booking-guards';
import { offerAcceptanceGuard } from '../offers/offer-acceptance-guard';
import {
  actorMayMakeTransition,
  APPLICATION_TRANSITIONS,
  type ApplicationTransition,
  findTransition,
} from './transitions';

describe('transition table (application-lifecycle spec)', () => {
  it('The transition table for this release is exactly the sixteen rows', () => {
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
      { from: 'OFFER_ACCEPTED', to: 'BOOKING_PENDING_CHECK', actor: ['loan_operations'] },
      { from: 'BOOKING_PENDING_CHECK', to: 'BOOKED', actor: ['loan_operations_supervisor'] },
      { from: 'BOOKING_PENDING_CHECK', to: 'BOOKING_FAILED', actor: ['loan_operations_supervisor'] },
      { from: 'BOOKING_FAILED', to: 'BOOKED', actor: ['loan_operations'] },
      { from: 'BOOKED', to: 'DISBURSED', actor: ['loan_operations_supervisor', 'loan_operations'] },
    ]);
  });

  it('has a guard hook on each of the eleven moves added by AIM-4 to AIM-8 and none on the first five', () => {
    expect(APPLICATION_TRANSITIONS.slice(0, 5).filter((row) => row.guard)).toEqual([]);
    const added = APPLICATION_TRANSITIONS.slice(5);
    expect(added).toHaveLength(11);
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

  it.each([
    [ApplicationStatus.OfferAccepted, ApplicationStatus.BookingPendingCheck, bookingSubmissionGuard],
    [ApplicationStatus.BookingPendingCheck, ApplicationStatus.Booked, bookingCheckedGuard],
    [ApplicationStatus.BookingPendingCheck, ApplicationStatus.BookingFailed, bookingFailedGuard],
    [ApplicationStatus.BookingFailed, ApplicationStatus.Booked, bookingRetryGuard],
    [ApplicationStatus.Booked, ApplicationStatus.Disbursed, payoutGuard],
  ])('guards the move %s to %s with its booking guard', (from, to, guard) => {
    expect(findTransition(from, to)?.guard).toBe(guard);
  });

  it('lets no staff role make a booking move the table does not name, and never the system', () => {
    const staff = (role: Role) => ({ type: 'staff' as const, userId: 'u', role });
    const submit = findTransition(ApplicationStatus.OfferAccepted, ApplicationStatus.BookingPendingCheck);
    const check = findTransition(ApplicationStatus.BookingPendingCheck, ApplicationStatus.Booked);
    const retry = findTransition(ApplicationStatus.BookingFailed, ApplicationStatus.Booked);
    const payout = findTransition(ApplicationStatus.Booked, ApplicationStatus.Disbursed);

    expect(submit && actorMayMakeTransition(submit, staff(Role.LoanOperations))).toBe(true);
    expect(submit && actorMayMakeTransition(submit, staff(Role.LoanOperationsSupervisor))).toBe(false);
    expect(check && actorMayMakeTransition(check, staff(Role.LoanOperationsSupervisor))).toBe(true);
    expect(check && actorMayMakeTransition(check, staff(Role.LoanOperations))).toBe(false);
    expect(retry && actorMayMakeTransition(retry, staff(Role.LoanOperations))).toBe(true);
    expect(retry && actorMayMakeTransition(retry, staff(Role.LoanOperationsSupervisor))).toBe(false);
    expect(payout && actorMayMakeTransition(payout, staff(Role.LoanOperations))).toBe(true);
    expect(payout && actorMayMakeTransition(payout, staff(Role.LoanOperationsSupervisor))).toBe(true);
    expect(payout && actorMayMakeTransition(payout, staff(Role.LoanOfficer))).toBe(false);
    for (const row of [submit, check, retry, payout]) {
      expect(row && actorMayMakeTransition(row, { type: 'system' })).toBe(false);
    }
  });

  it('has no row for a move the spec does not list', () => {
    expect(findTransition(ApplicationStatus.Referred, ApplicationStatus.Approved)).toBeUndefined();
    expect(findTransition(ApplicationStatus.Referred, ApplicationStatus.OfferAccepted)).toBeUndefined();
    expect(findTransition(ApplicationStatus.Declined, ApplicationStatus.Approved)).toBeUndefined();
    expect(findTransition(ApplicationStatus.BookingFailed, ApplicationStatus.Disbursed)).toBeUndefined();
    expect(findTransition(ApplicationStatus.BookingPendingCheck, ApplicationStatus.Disbursed)).toBeUndefined();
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
