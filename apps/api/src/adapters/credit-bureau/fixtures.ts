import type { BureauFileDepth } from '@whitebank-lending-mvp/contracts';

/**
 * Synthetic bureau reports keyed by customer reference (simulated-services
 * spec). Amounts are decimal strings (ADR-001 R3). Data only.
 */
export interface BureauFixture {
  readonly reference: string;
  readonly fileDepth: BureauFileDepth;
  readonly tradeLines: number;
  readonly creditHistoryYears: number;
  readonly existingDefault: boolean;
  readonly recentMissedPayment: boolean;
  readonly monthlyObligations: string;
}

export const BUREAU_FIXTURES: Readonly<Record<string, BureauFixture>> = {
  // Maria Santos
  'SYN-0001': { reference: 'SIM-CB-0001', fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
  // Joel Reyes
  'SYN-0002': { reference: 'SIM-CB-0002', fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, existingDefault: false, recentMissedPayment: false, monthlyObligations: '12000.00' },
  // Ramon Cruz
  'SYN-0003': { reference: 'SIM-CB-0003', fileDepth: 'full', tradeLines: 4, creditHistoryYears: 9, existingDefault: false, recentMissedPayment: false, monthlyObligations: '18000.00' },
  // Liza Navarro
  'SYN-0004': { reference: 'SIM-CB-0004', fileDepth: 'full', tradeLines: 5, creditHistoryYears: 6, existingDefault: false, recentMissedPayment: false, monthlyObligations: '10000.00' },
  // Nico Villareal
  'SYN-0005': { reference: 'SIM-CB-0005', fileDepth: 'full', tradeLines: 8, creditHistoryYears: 10, existingDefault: false, recentMissedPayment: false, monthlyObligations: '21500.00' },
  // Rafael Gomez
  'SYN-0006': { reference: 'SIM-CB-0006', fileDepth: 'full', tradeLines: 7, creditHistoryYears: 12, existingDefault: false, recentMissedPayment: false, monthlyObligations: '15000.00' },
};

/** What the bureau returns for an applicant it holds no file on. */
export const NO_FILE_FIXTURE: BureauFixture = {
  reference: 'SIM-CB-NONE',
  fileDepth: 'none',
  tradeLines: 0,
  creditHistoryYears: 0,
  existingDefault: false,
  recentMissedPayment: false,
  monthlyObligations: '0.00',
};
