import {
  CONSENT_LABELS,
  CONSENT_TEXTS,
  CONSENT_TEXT_VERSIONS,
  CONSENT_TYPES,
  formatPercent,
  formatPesos,
  REASON_CODES,
  REASON_TEXT,
  ReasonCode,
  type ReasonInstance,
  renderReason,
} from './applications';
import { INPUT_MESSAGES } from './limits';

describe('formatPercent', () => {
  it.each([
    ['0.141176', '14.1%'],
    ['0.43', '43%'],
    ['0.40', '40%'],
    ['0.4', '40%'],
    ['0.15', '15%'],
    ['0.2', '20%'],
    ['0.30', '30%'],
    ['0', '0%'],
    ['1.25', '125%'],
    ['0.1415', '14.2%'],
    ['0.14149', '14.1%'],
    ['0.0005', '0.1%'],
    ['0.00049', '0%'],
    ['0.999', '99.9%'],
    ['0.9995', '100%'],
  ])('formats %s as %s, half-up to one decimal with a trailing ".0" dropped', (ratio, expected) => {
    expect(formatPercent(ratio)).toBe(expected);
  });

  it.each(['abc', '', '-0.1', '0,5', '1e-3', '.5'])('refuses "%s" without echoing it', (value) => {
    expect(() => formatPercent(value)).toThrow(new RangeError('Expected a non-negative decimal string'));
  });

  it('refuses a JavaScript number', () => {
    expect(() => formatPercent(0.43 as unknown as string)).toThrow(RangeError);
  });
});

describe('formatPesos', () => {
  it.each([
    ['20000.00', '₱20,000.00'],
    ['500000.00', '₱500,000.00'],
    ['300000.01', '₱300,000.01'],
    ['10000000.00', '₱10,000,000.00'],
    ['189119.88', '₱189,119.88'],
    ['5253.45', '₱5,253.45'],
    ['0.5', '₱0.50'],
    ['0', '₱0.00'],
    ['12', '₱12.00'],
    ['1.005', '₱1.01'],
    ['1.004', '₱1.00'],
  ])('formats %s as %s', (amount, expected) => {
    expect(formatPesos(amount)).toBe(expected);
  });
});

describe('reason codes', () => {
  it('lists the twelve codes of the automated-decision spec', () => {
    expect([...REASON_CODES].sort()).toEqual(
      [
        'KO_AGE',
        'KO_SANCTIONS',
        'KO_EXISTING_DEFAULT',
        'DECLINE_SCORE_BAND',
        'REF_DTI',
        'REF_INCOME_MISMATCH',
        'REF_THIN_FILE',
        'REF_ABOVE_AUTO_LIMIT',
        'REF_SCORE_BAND',
        'REF_IDENTITY_NOT_VERIFIED',
        'REF_BUREAU_UNAVAILABLE',
        'REF_KYC_AML_UNAVAILABLE',
      ].sort(),
    );
  });

  const samples: readonly ReasonInstance[] = [
    { code: 'KO_AGE', params: { ageYears: 20, minAge: 21, maxAge: 65 } },
    { code: 'KO_SANCTIONS', params: {} },
    { code: 'KO_EXISTING_DEFAULT', params: {} },
    { code: 'DECLINE_SCORE_BAND', params: { score: 577, referMinScore: 600 } },
    { code: 'REF_DTI', params: { dti: '0.43', maxRatio: '0.40' } },
    {
      code: 'REF_INCOME_MISMATCH',
      params: { declaredMonthlyIncome: '60000.00', verifiedMonthlyIncome: '50000.00', variance: '0.2', maxVariance: '0.15' },
    },
    { code: 'REF_THIN_FILE', params: { tradeLines: 1 } },
    { code: 'REF_ABOVE_AUTO_LIMIT', params: { amount: '500000.00', limit: '300000.00' } },
    { code: 'REF_SCORE_BAND', params: { score: 612, referMinScore: 600, approveMinScore: 700 } },
    { code: 'REF_IDENTITY_NOT_VERIFIED', params: {} },
    { code: 'REF_BUREAU_UNAVAILABLE', params: { cause: 'outage' } },
    { code: 'REF_KYC_AML_UNAVAILABLE', params: { cause: 'timeout' } },
  ];

  it('has a sample for every code, so none goes untested', () => {
    expect(samples.map((sample) => sample.code).sort()).toEqual([...REASON_CODES].sort());
    expect(Object.keys(REASON_TEXT).sort()).toEqual([...REASON_CODES].sort());
  });

  it.each(samples)('renders $code with its values', (sample) => {
    expect(renderReason(sample).length).toBeGreaterThan(0);
  });

  it.each([
    [{ code: 'REF_DTI', params: { dti: '0.43', maxRatio: '0.40' } }, 'Debt-to-income 43% is above 40%.'],
    [{ code: 'REF_DTI', params: { dti: '0.4125', maxRatio: '0.4' } }, 'Debt-to-income 41.3% is above 40%.'],
    [{ code: 'REF_THIN_FILE', params: { tradeLines: 1 } }, 'Thin credit bureau file: 1 trade line.'],
    [{ code: 'REF_THIN_FILE', params: { tradeLines: 2 } }, 'Thin credit bureau file: 2 trade lines.'],
    [{ code: 'REF_THIN_FILE', params: { tradeLines: 0 } }, 'Thin credit bureau file: 0 trade lines.'],
    [
      { code: 'REF_SCORE_BAND', params: { score: 612, referMinScore: 600, approveMinScore: 700 } },
      'Score 612 is in the referral band (600–699).',
    ],
    [{ code: 'KO_SANCTIONS', params: {} }, 'Possible match on the simulated sanctions list.'],
    [{ code: 'REF_IDENTITY_NOT_VERIFIED', params: {} }, 'Identity not verified by the simulated KYC/AML screening.'],
    [
      { code: 'REF_BUREAU_UNAVAILABLE', params: { cause: 'outage' } },
      'Credit bureau unavailable (simulated outage): routed to manual review.',
    ],
    [
      { code: 'REF_BUREAU_UNAVAILABLE', params: { cause: 'timeout' } },
      'Credit bureau unavailable (simulated timeout): routed to manual review.',
    ],
    [
      { code: 'REF_KYC_AML_UNAVAILABLE', params: { cause: 'outage' } },
      'KYC/AML screening unavailable (simulated outage): routed to manual review.',
    ],
    [{ code: 'KO_AGE', params: { ageYears: 66, minAge: 21, maxAge: 65 } }, 'Age 66 is outside the allowed range of 21 to 65.'],
    [{ code: 'DECLINE_SCORE_BAND', params: { score: 577, referMinScore: 600 } }, 'Score 577 is below the minimum of 600.'],
    [
      { code: 'REF_ABOVE_AUTO_LIMIT', params: { amount: '300000.01', limit: '300000.00' } },
      'Amount ₱300,000.01 is above the auto-approval limit of ₱300,000.00.',
    ],
    [
      {
        code: 'REF_INCOME_MISMATCH',
        params: { declaredMonthlyIncome: '60000.00', verifiedMonthlyIncome: '50000.00', variance: '0.2', maxVariance: '0.15' },
      },
      'Declared income ₱60,000.00 differs from verified income ₱50,000.00 by 20%, above 15%.',
    ],
  ] as readonly [ReasonInstance, string][])('words %j as the specs read', (reason, expected) => {
    expect(renderReason(reason)).toBe(expected);
  });

  it('exposes the code constants as the strings the database stores', () => {
    expect(ReasonCode.RefDti).toBe('REF_DTI');
  });
});

describe('consents', () => {
  it('names the three consent types the database allows, each with a label and a text version', () => {
    expect([...CONSENT_TYPES].sort()).toEqual(['credit_bureau_check', 'data_processing', 'terms_and_conditions']);
    for (const type of CONSENT_TYPES) {
      expect(CONSENT_LABELS[type].length).toBeGreaterThan(0);
      expect(CONSENT_TEXT_VERSIONS[type]).toMatch(/^v[0-9]+$/);
    }
  });

  it('has a non-empty sample wording for every consent type', () => {
    for (const type of CONSENT_TYPES) {
      expect(CONSENT_TEXTS[type].trim().length).toBeGreaterThan(0);
    }
  });
});

describe('application input messages', () => {
  it('words the product limits the way the loan-applications spec reads', () => {
    expect(INPUT_MESSAGES.amountOutOfRange('20000.00', '500000.00')).toBe('Amount must be between ₱20,000.00 and ₱500,000.00.');
    expect(INPUT_MESSAGES.tenorOutOfRange(6, 36)).toBe('Tenor must be 6 to 36 months.');
  });

  it('has the exact strings the spec quotes', () => {
    expect(INPUT_MESSAGES.declaredIncomeRequired).toBe('Enter declared monthly income.');
    expect(INPUT_MESSAGES.consentsRequired).toBe('All three consents are required before submitting.');
  });

  it('states the income ceiling from the one constant', () => {
    expect(INPUT_MESSAGES.incomeInvalid).toContain('₱10,000,000.00');
  });
});
