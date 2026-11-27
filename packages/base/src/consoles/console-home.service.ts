import { Injectable } from '@nestjs/common';
import type { Console, ConsoleHome, Principal, UpcomingFeature } from '@whitebank-lending-mvp/core';

/** Features each console will gain in later backlog items, shown as "Not built yet". */
export const UPCOMING_FEATURES: Readonly<Record<Console, readonly UpcomingFeature[]>> = {
  backoffice: [
    { key: 'case-list', label: 'Case list', item: 'AIM-2' },
    { key: 'referral-review', label: 'Referral review', item: 'AIM-4' },
    { key: 'approvals', label: 'Approvals', item: 'AIM-5' },
    { key: 'booking', label: 'Booking', item: 'AIM-7' },
  ],
  admin: [{ key: 'simulated-services', label: 'Simulated service controls', item: 'AIM-9' }],
};

@Injectable()
export class ConsoleHomeService {
  forPrincipal(principal: Principal): ConsoleHome {
    return {
      user: { id: principal.userId, displayName: principal.displayName, role: principal.role },
      console: principal.console,
      upcoming: UPCOMING_FEATURES[principal.console],
    };
  }
}
