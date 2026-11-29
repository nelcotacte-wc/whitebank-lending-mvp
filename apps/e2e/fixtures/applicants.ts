// Which seeded applicant and inputs each journey uses, by width (design D6). Amounts are
// strings. Expected outcomes live in the journeys, taken from the spec, not here.
import { type TestInfo } from '@playwright/test';

export interface ApplicantInput {
  readonly applicant: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declaredIncome: string;
  readonly verifiedIncome: string;
}

type Width = 'desktop' | 'phone';

/** Ramon Cruz's applications are auto-declined, which is not open, so any journey may reuse him. */
export const ramonCruz: ApplicantInput = {
  applicant: 'Ramon Cruz',
  amount: '100000.00',
  tenorMonths: 12,
  declaredIncome: '70000.00',
  verifiedIncome: '70000.00',
};

export const allocation = {
  /** The serial group: auto-approved, decision record, replay. */
  autoApproved: {
    desktop: { applicant: 'Maria Santos', amount: '150000.00', tenorMonths: 24, declaredIncome: '85000.00', verifiedIncome: '85000.00' },
    phone: { applicant: 'Rafael Gomez', amount: '250000.00', tenorMonths: 36, declaredIncome: '120000.00', verifiedIncome: '120000.00' },
  },
  referred: {
    desktop: { applicant: 'Joel Reyes', amount: '200000.00', tenorMonths: 24, declaredIncome: '40000.00', verifiedIncome: '40000.00' },
    phone: { applicant: 'Liza Navarro', amount: '180000.00', tenorMonths: 24, declaredIncome: '60000.00', verifiedIncome: '50000.00' },
  },
  /** Desktop only: a second application for an applicant who already has an open one. */
  secondApplication: {
    desktop: { applicant: 'Nico Villareal', amount: '150000.00', tenorMonths: 24, declaredIncome: '50000.00', verifiedIncome: '50000.00' },
  },
  /** Capture and submit, auto-declined, double click, out-of-limit amount, approver outside her view. */
  autoDeclined: { desktop: ramonCruz, phone: ramonCruz },
  /**
   * Part 2 (AIM-10). Maria Santos's second case is the booking
   * timeout and its retry, her third is the bureau outage (design D2). Both are submitted after F1 disbursed
   * her first case, so she has no open application.
   */
  autoApprovedAgain: {
    desktop: { applicant: 'Maria Santos', amount: '150000.00', tenorMonths: 24, declaredIncome: '85000.00', verifiedIncome: '85000.00' },
  },
  bureauOutage: {
    desktop: { applicant: 'Maria Santos', amount: '150000.00', tenorMonths: 24, declaredIncome: '85000.00', verifiedIncome: '85000.00' },
  },
  /** Phone only: Rafael Gomez's second case, above Ben Castro's authority, after F1 at phone width disbursed his first. */
  aboveAuthority: {
    phone: { applicant: 'Rafael Gomez', amount: '500000.00', tenorMonths: 36, declaredIncome: '120000.00', verifiedIncome: '120000.00' },
  },
} as const satisfies Record<string, Partial<Record<Width, ApplicantInput>>>;

/**
 * The synthetic settlement accounts the booking steps pay out to, one per journey (design D8). They are
 * 12 digits, inside the 10 to 16 the booking form accepts, and belong to no real account.
 */
export const destinations = {
  f1Desktop: '100200300401',
  f2Desktop: '100200300402',
  f1Phone: '100200300403',
  f2Phone: '100200300404',
  retryDesktop: '100200300405',
} as const;

/** What the loan officer types to recommend a counter-offer (spec: F2 scenarios). Amounts are typed as the spec writes them. */
export interface CounterOfferInput {
  readonly amount: string;
  readonly tenorMonths: number;
  /** The reason as the recommendation form lists it. */
  readonly reason: string;
  readonly note: string;
}

export const counterOffers = {
  joelReyes: { amount: '120000', tenorMonths: 36, reason: 'Affordability', note: 'Lower instalment fits his take-home pay.' },
  lizaNavarro: { amount: '150000', tenorMonths: 24, reason: 'Income evidence', note: 'Verified income supports a smaller loan.' },
} as const satisfies Record<string, CounterOfferInput>;

/**
 * The applicant a journey uses in the running project: `group.desktop` in `desktop`,
 * `group.phone` in `phone`. Throws when the group has none for it, or the project is neither.
 * Example: `forProject(allocation.autoDeclined, test.info())`.
 */
export function forProject(group: Partial<Record<Width, ApplicantInput>>, testInfo: Pick<TestInfo, 'project'>): ApplicantInput {
  const name = testInfo.project.name;
  if (name !== 'desktop' && name !== 'phone') {
    throw new Error(`forProject works in the desktop and phone projects, not "${name}".`);
  }
  const input = group[name];
  if (input === undefined) {
    throw new Error(`No applicant is allocated for the ${name} project.`);
  }
  return input;
}
