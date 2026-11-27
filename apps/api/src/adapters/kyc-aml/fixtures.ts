import type { SanctionsMatch } from '@whitebank-lending-mvp/contracts';

/** Synthetic KYC/AML results keyed by customer reference (simulated-services spec). Data only. */
export interface KycAmlFixture {
  readonly reference: string;
  readonly identityVerified: boolean;
  readonly sanctionsMatch: SanctionsMatch | null;
}

export const SIMULATED_SANCTIONS_LIST = 'Simulated sanctions list';

export const KYC_AML_FIXTURES: Readonly<Record<string, KycAmlFixture>> = {
  // Maria Santos
  'SYN-0001': { reference: 'SIM-KYC-0001', identityVerified: true, sanctionsMatch: null },
  // Joel Reyes
  'SYN-0002': { reference: 'SIM-KYC-0002', identityVerified: true, sanctionsMatch: null },
  // Ramon Cruz
  'SYN-0003': {
    reference: 'SIM-KYC-0003',
    identityVerified: true,
    sanctionsMatch: { list: SIMULATED_SANCTIONS_LIST, entryName: 'SIMULATED WATCHLIST ENTRY 0003' },
  },
  // Liza Navarro
  'SYN-0004': { reference: 'SIM-KYC-0004', identityVerified: true, sanctionsMatch: null },
  // Nico Villareal
  'SYN-0005': { reference: 'SIM-KYC-0005', identityVerified: true, sanctionsMatch: null },
  // Rafael Gomez
  'SYN-0006': { reference: 'SIM-KYC-0006', identityVerified: true, sanctionsMatch: null },
};

/** An applicant the service holds no record on: identity cannot be verified, no sanctions match. */
export const UNKNOWN_APPLICANT_FIXTURE: KycAmlFixture = {
  reference: 'SIM-KYC-NONE',
  identityVerified: false,
  sanctionsMatch: null,
};
