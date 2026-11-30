import { Role } from '@whitebank-lending-mvp/core/api';
import { describe, expect, it } from 'vitest';
import {
  CAN_RETRY_BOOKING,
  CAN_RETRY_DISBURSEMENT,
  joelDisbursedCase,
  mariaApprovedCase,
  mariaBookedCase,
  mariaBookingFailedCase,
  mariaOfferAcceptedCase,
  NO_CASE_ACTIONS,
  bookingAttempt,
} from '@/test-support/application-fixtures';
import { hasActionPanel, railPanels } from './shown-panels';

describe('railPanels', () => {
  it('keeps the offer in the rail of the loan officer before and after the acceptance', () => {
    const before = mariaApprovedCase({ offer: mariaOfferAcceptedCase().offer, actions: { ...NO_CASE_ACTIONS, acceptOffer: true } });
    const after = mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS });

    expect(railPanels(before, Role.LoanOfficer).offer).toBe(true);
    expect(railPanels(after, Role.LoanOfficer).offer).toBe(true);
    expect(hasActionPanel(after, Role.LoanOfficer)).toBe(false);
  });

  it('puts the offer with the information for a role that does not work on it', () => {
    expect(railPanels(mariaOfferAcceptedCase({ actions: NO_CASE_ACTIONS }), Role.Approver).offer).toBe(false);
  });

  it('keeps the disbursement in the rail of loan operations from BOOKED to DISBURSED, and not for others', () => {
    expect(railPanels(mariaBookedCase([], { actions: CAN_RETRY_DISBURSEMENT }), Role.LoanOperations).disbursement).toBe(true);
    expect(railPanels(joelDisbursedCase({ actions: NO_CASE_ACTIONS }), Role.LoanOperations).disbursement).toBe(true);
    expect(railPanels(joelDisbursedCase({ actions: NO_CASE_ACTIONS }), Role.Approver).disbursement).toBe(false);
  });

  it('places the booking failure by the retry action or the loan operations role', () => {
    const failed = mariaBookingFailedCase([bookingAttempt({ sequence: 1 })], { actions: CAN_RETRY_BOOKING });
    expect(railPanels(failed, undefined).bookingFailure).toBe(true);
    expect(railPanels(mariaBookingFailedCase([bookingAttempt({ sequence: 1 })], { actions: NO_CASE_ACTIONS }), Role.Approver).bookingFailure).toBe(false);
  });
});
