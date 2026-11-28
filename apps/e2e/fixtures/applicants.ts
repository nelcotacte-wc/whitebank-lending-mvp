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
} as const satisfies Record<string, Partial<Record<Width, ApplicantInput>>>;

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
