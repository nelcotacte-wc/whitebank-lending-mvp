import { ApplicationStatus, APPLICATION_STATUSES, Role } from '@whitebank-lending-mvp/core';
import { CASE_VIEWS, caseOutsideViewDetail, caseViewFor, isInCaseView } from './case-views';

describe('CASE_VIEWS (loan-applications: role views)', () => {
  it('gives the loan officer every status', () => {
    expect([...CASE_VIEWS.loan_officer].sort()).toEqual([...APPLICATION_STATUSES].sort());
  });

  it('gives the approver RECOMMENDED, APPROVED and DECLINED', () => {
    expect([...CASE_VIEWS.approver].sort()).toEqual(['APPROVED', 'DECLINED', 'RECOMMENDED']);
  });

  it('gives loan operations and the supervisor the booking and disbursement statuses', () => {
    const expected = ['BOOKED', 'BOOKING_FAILED', 'BOOKING_PENDING_CHECK', 'DISBURSED', 'OFFER_ACCEPTED'];
    expect([...CASE_VIEWS.loan_operations].sort()).toEqual(expected);
    expect([...CASE_VIEWS.loan_operations_supervisor].sort()).toEqual(expected);
  });

  it('gives the tenant administrator no view', () => {
    expect(caseViewFor(Role.TenantAdmin)).toEqual([]);
    expect(isInCaseView(Role.TenantAdmin, ApplicationStatus.Referred)).toBe(false);
  });

  it('keeps REFERRED out of every view but the loan officer\'s', () => {
    expect(isInCaseView(Role.LoanOfficer, ApplicationStatus.Referred)).toBe(true);
    expect(isInCaseView(Role.Approver, ApplicationStatus.Referred)).toBe(false);
    expect(isInCaseView(Role.LoanOperations, ApplicationStatus.Referred)).toBe(false);
  });

  it('words the refusal with the role label', () => {
    expect(caseOutsideViewDetail(Role.Approver)).toBe("Your role (Approver) can't open this case at its current stage.");
  });
});
