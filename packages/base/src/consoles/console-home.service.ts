import { Injectable } from '@nestjs/common';
import { type AvailableFeature, type Console, type ConsoleHome, type Principal, Role, type UpcomingFeature } from '@whitebank-lending-mvp/core';

/** Features each console will gain in later backlog items, shown as "Not built yet". */
export const UPCOMING_FEATURES: Readonly<Record<Console, readonly UpcomingFeature[]>> = {
  backoffice: [
    { key: 'referral-review', label: 'Referral review', item: 'AIM-4' },
    { key: 'approvals', label: 'Approvals', item: 'AIM-5' },
    { key: 'booking', label: 'Booking', item: 'AIM-7' },
  ],
  admin: [{ key: 'simulated-services', label: 'Simulated service controls', item: 'AIM-9' }],
};

const CASE_LIST: AvailableFeature = { key: 'case-list', label: 'Case list', href: '/cases' };
const NEW_APPLICATION: AvailableFeature = { key: 'new-application', label: 'New application', href: '/applications/new' };

/** What each role can open now, chosen by the server. The tenant administrator has no case features. */
function availableFor(role: Role): readonly AvailableFeature[] {
  switch (role) {
    case Role.LoanOfficer:
      return [CASE_LIST, NEW_APPLICATION];
    case Role.Approver:
    case Role.LoanOperations:
    case Role.LoanOperationsSupervisor:
      return [CASE_LIST];
    case Role.TenantAdmin:
      return [];
  }
}

@Injectable()
export class ConsoleHomeService {
  forPrincipal(principal: Principal): ConsoleHome {
    return {
      user: { id: principal.userId, displayName: principal.displayName, role: principal.role },
      console: principal.console,
      available: availableFor(principal.role),
      upcoming: UPCOMING_FEATURES[principal.console],
    };
  }
}
