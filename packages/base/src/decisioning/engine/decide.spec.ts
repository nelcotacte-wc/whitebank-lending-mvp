import type { CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import { MoneyDecimal, renderReason, type VersionsView } from '@whitebank-lending-mvp/core';
import { SEED_PERSONAL_LOAN_V1, SEED_RULE_SET_V1_DEFINITION, SEED_SCORECARD_V1_DEFINITION } from '../../seed/seed-data';
import { bandForScore, decide, ENGINE_VERSION, replay, toStoredParts } from './index';
import type { DecisionInput, DecisionProduct, StoredDecision, Unavailable } from './index';

// Sanity tests for the persona table in design D4 (fixture values from the
// simulated-services spec). The full scenario suite is task 4.2.

const ruleSet = SEED_RULE_SET_V1_DEFINITION;
const scorecard = SEED_SCORECARD_V1_DEFINITION;
const product = SEED_PERSONAL_LOAN_V1;

function bureau(overrides: Partial<CreditBureauReport>): CreditBureauReport {
  return {
    simulated: true,
    provider: 'Simulated credit bureau',
    reference: 'SIM-CB-0001',
    producedAt: '2026-11-28T00:00:00.000Z',
    fileDepth: 'full',
    tradeLines: 6,
    creditHistoryYears: 7,
    existingDefault: false,
    recentMissedPayment: false,
    monthlyObligations: '12000.00',
    ...overrides,
  };
}

function kyc(overrides: Partial<KycAmlResult> = {}): KycAmlResult {
  return {
    simulated: true,
    provider: 'Simulated KYC/AML',
    reference: 'SIM-KYC-0001',
    producedAt: '2026-11-28T00:00:00.000Z',
    identityVerified: true,
    sanctionsMatch: null,
    ...overrides,
  };
}

function down(cause: 'outage' | 'timeout'): Unavailable {
  return { status: 'unavailable', cause, simulated: true, provider: 'Simulated Service', at: '2026-11-28T00:00:00.000Z' };
}

interface Persona {
  readonly name: string;
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declared: string;
  readonly verified: string;
  readonly employmentType: 'employed' | 'self_employed';
  readonly report: CreditBureauReport;
  readonly screening: KycAmlResult;
}

const MARIA: Persona = {
  name: 'Maria Santos',
  amount: '150000.00',
  tenorMonths: 24,
  declared: '85000.00',
  verified: '85000.00',
  employmentType: 'employed',
  report: bureau({ fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, monthlyObligations: '12000.00' }),
  screening: kyc(),
};
const JOEL: Persona = {
  name: 'Joel Reyes',
  amount: '200000.00',
  tenorMonths: 24,
  declared: '40000.00',
  verified: '40000.00',
  employmentType: 'employed',
  report: bureau({ fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, monthlyObligations: '12000.00' }),
  screening: kyc(),
};
const RAMON: Persona = {
  name: 'Ramon Cruz',
  amount: '100000.00',
  tenorMonths: 12,
  declared: '70000.00',
  verified: '70000.00',
  employmentType: 'employed',
  report: bureau({ fileDepth: 'full', tradeLines: 4, creditHistoryYears: 9, monthlyObligations: '18000.00' }),
  screening: kyc({
    sanctionsMatch: { list: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' },
  }),
};
const LIZA: Persona = {
  name: 'Liza Navarro',
  amount: '180000.00',
  tenorMonths: 24,
  declared: '60000.00',
  verified: '50000.00',
  employmentType: 'employed',
  report: bureau({ fileDepth: 'full', tradeLines: 5, creditHistoryYears: 6, monthlyObligations: '10000.00' }),
  screening: kyc(),
};
const NICO: Persona = {
  name: 'Nico Villareal',
  amount: '150000.00',
  tenorMonths: 24,
  declared: '50000.00',
  verified: '50000.00',
  employmentType: 'employed',
  report: bureau({ fileDepth: 'full', tradeLines: 8, creditHistoryYears: 10, monthlyObligations: '21500.00' }),
  screening: kyc(),
};
const RAFAEL: Persona = {
  name: 'Rafael Gomez',
  amount: '500000.00',
  tenorMonths: 36,
  declared: '120000.00',
  verified: '120000.00',
  employmentType: 'self_employed',
  report: bureau({ fileDepth: 'full', tradeLines: 7, creditHistoryYears: 12, monthlyObligations: '15000.00' }),
  screening: kyc(),
};

function inputFor(persona: Persona, overrides: Partial<DecisionInput['services']> = {}): DecisionInput {
  return {
    application: {
      amount: persona.amount,
      tenorMonths: persona.tenorMonths,
      declaredMonthlyIncome: persona.declared,
      verifiedMonthlyIncome: persona.verified,
      employmentType: persona.employmentType,
      ageYears: 40,
      decisionDate: '2026-11-28',
    },
    services: {
      creditBureau: { status: 'available', result: persona.report },
      kycAml: { status: 'available', result: persona.screening },
      ...overrides,
    },
  };
}

const run = (input: DecisionInput) => decide(input, ruleSet, scorecard, product);

describe('decide: persona table', () => {
  const cases: readonly [Persona, string, number, string, readonly string[]][] = [
    [MARIA, 'AUTO_APPROVED', 742, 'A', []],
    [JOEL, 'REFERRED', 612, 'C', ['REF_THIN_FILE', 'REF_SCORE_BAND']],
    [LIZA, 'REFERRED', 732, 'B', ['REF_INCOME_MISMATCH']],
    [NICO, 'REFERRED', 707, 'B', ['REF_DTI']],
    [RAFAEL, 'REFERRED', 722, 'B', ['REF_ABOVE_AUTO_LIMIT']],
  ];

  it.each(cases)('%s: %s, score %s, grade %s', (persona, outcome, score, grade, reasonCodes) => {
    const result = run(inputFor(persona));
    expect(result.engineVersion).toBe(ENGINE_VERSION);
    expect(result.outcome).toBe(outcome);
    expect(result.score).toBe(score);
    expect(result.grade).toBe(grade);
    expect(result.reasonCodes).toEqual(reasonCodes);
  });

  it('declines Ramon Cruz on sanctions without a score and without recommended terms', () => {
    const result = run(inputFor(RAMON));
    expect(result.outcome).toBe('AUTO_DECLINED');
    expect(result.reasonCodes).toEqual(['KO_SANCTIONS']);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
    expect(result.scoreBreakdown).toBeNull();
    expect(result.recommendedTerms).toBeNull();
    expect(result.rules.filter((entry) => entry.kind === 'trigger').every((entry) => entry.result === 'not_evaluated')).toBe(true);
  });

  it("gives Maria's breakdown and derived values", () => {
    const result = run(inputFor(MARIA));
    expect(result.scoreBreakdown?.lines.map((line) => [line.key, line.points])).toEqual([
      ['base', 552],
      ['credit_history', 70],
      ['file_depth', 45],
      ['debt_to_income', 45],
      ['employment', 30],
      ['recent_missed_payment', 0],
    ]);
    expect(result.scoreBreakdown?.total).toBe(742);
    expect(result.derived.debtToIncome).toBe('0.14117647');
    expect(result.derived.incomeVariance).toBe('0.00000000');
    expect(result.recommendedTerms).toEqual({ amount: '150000.00', tenorMonths: 24, note: null });
  });

  it("recommends 160000.00 over 24 months for Joel and words his reasons plainly", () => {
    const result = run(inputFor(JOEL));
    expect(result.recommendedTerms).toEqual({ amount: '160000.00', tenorMonths: 24, note: null });
    expect(result.reasons.map(renderReason)).toEqual([
      'Thin credit bureau file: 1 trade line.',
      'Score 612 is in the referral band (600–699).',
    ]);
  });

  it('words Nico\'s reason with the stored percentages', () => {
    expect(run(inputFor(NICO)).reasons.map(renderReason)).toEqual(['Debt-to-income 43% is above 40%.']);
  });
});

describe('decide: boundaries and outages', () => {
  it('bandForScore declines 599, refers 600 and 699, approves 700', () => {
    expect([599, 600, 699, 700].map((score) => bandForScore(score, ruleSet.bands))).toEqual([
      'decline',
      'refer',
      'refer',
      'approve',
    ]);
  });

  it('treats DTI of exactly 40% and income variance of exactly 15% as no trigger', () => {
    const exact = { ...LIZA, declared: '57500.00', report: bureau({ ...LIZA.report, monthlyObligations: '20000.00', creditHistoryYears: 8 }) };
    const result = run(inputFor(exact));
    expect(result.reasonCodes).toEqual([]);
    expect(run(inputFor({ ...exact, declared: '57500.01' })).reasonCodes).toEqual(['REF_INCOME_MISMATCH']);
  });

  it('keeps 300000.00 on the auto-approval limit and refers 300000.01', () => {
    expect(run(inputFor({ ...MARIA, amount: '300000.00' })).outcome).toBe('AUTO_APPROVED');
    expect(run(inputFor({ ...MARIA, amount: '300000.01' })).reasonCodes).toEqual(['REF_ABOVE_AUTO_LIMIT']);
  });

  it('refers a clean applicant when the bureau is down, without a score', () => {
    const result = run(inputFor(MARIA, { creditBureau: down('timeout') }));
    expect(result.outcome).toBe('REFERRED');
    expect(result.reasonCodes).toEqual(['REF_BUREAU_UNAVAILABLE']);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
    expect(result.derived.debtToIncome).toBeNull();
    expect(result.reasons.map(renderReason)).toEqual([
      'Credit bureau unavailable (simulated timeout): routed to manual review.',
    ]);
  });

  it('still declines a sanctions match when the bureau is down', () => {
    const result = run(inputFor(RAMON, { creditBureau: down('outage') }));
    expect(result.outcome).toBe('AUTO_DECLINED');
    expect(result.reasonCodes).toEqual(['KO_SANCTIONS']);
    expect(result.score).toBeNull();
  });

  it('scores Maria but refers her when KYC/AML is down', () => {
    const result = run(inputFor(MARIA, { kycAml: down('outage') }));
    expect(result.outcome).toBe('REFERRED');
    expect(result.reasonCodes).toEqual(['REF_KYC_AML_UNAVAILABLE']);
    expect(result.score).toBe(742);
    expect(result.grade).toBe('A');
    expect(result.rules.find((entry) => entry.id === 'sanctions')?.result).toBe('not_evaluated');
  });

  it('Unverified identity blocks approval: Maria with identity not verified is referred, scored 742, grade A', () => {
    const result = run(inputFor({ ...MARIA, screening: kyc({ identityVerified: false }) }));
    expect(result.outcome).toBe('REFERRED');
    expect(result.reasonCodes).toEqual(['REF_IDENTITY_NOT_VERIFIED']);
    expect(result.score).toBe(742);
    expect(result.grade).toBe('A');
    expect(result.reasons.map(renderReason)).toEqual(['Identity not verified by the simulated KYC/AML screening.']);
    expect(result.rules.find((entry) => entry.id === 'identity_verified')).toEqual({
      id: 'identity_verified',
      kind: 'trigger',
      result: 'warn',
      value: 'not verified',
      threshold: 'verified',
    });
  });

  it('passes the identity rule when the identity is verified, and does not evaluate it when KYC/AML is down', () => {
    expect(run(inputFor(MARIA)).rules.find((entry) => entry.id === 'identity_verified')?.result).toBe('pass');
    const unavailable = run(inputFor(MARIA, { kycAml: down('outage') }));
    expect(unavailable.rules.find((entry) => entry.id === 'identity_verified')).toMatchObject({ result: 'not_evaluated', value: null });
    expect(unavailable.reasonCodes).toEqual(['REF_KYC_AML_UNAVAILABLE']);
  });

  it('Unverified identity does not stop a decline: a sanctions match with identity not verified is declined, not scored', () => {
    const result = run(
      inputFor({
        ...RAMON,
        screening: kyc({
          identityVerified: false,
          sanctionsMatch: { list: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' },
        }),
      }),
    );
    expect(result.outcome).toBe('AUTO_DECLINED');
    expect(result.reasonCodes).toEqual(['KO_SANCTIONS']);
    expect(result.score).toBeNull();
    expect(result.rules.find((entry) => entry.id === 'identity_verified')?.result).toBe('not_evaluated');
  });

  it('types product amounts as a string or MoneyDecimal, never a JS number', () => {
    const fromStrings: DecisionProduct = { minAmount: '10000.00', autoApprovalLimit: '300000.00' };
    const fromDecimals: DecisionProduct = { minAmount: new MoneyDecimal('10000.00'), autoApprovalLimit: new MoneyDecimal('300000.00') };
    // @ts-expect-error a JS number is not an exact amount (ADR-001 R2)
    const fromNumber: DecisionProduct = { minAmount: 10000, autoApprovalLimit: '300000.00' };
    // @ts-expect-error a JS number is not an exact amount (ADR-001 R2)
    const limitFromNumber: DecisionProduct = { minAmount: '10000.00', autoApprovalLimit: 300000 };

    expect(decide(inputFor(MARIA), ruleSet, scorecard, fromStrings)).toEqual(decide(inputFor(MARIA), ruleSet, scorecard, fromDecimals));
    expect([fromNumber, limitFromNumber]).toHaveLength(2);
  });

  it('recommends no amount when income supports less than the product minimum', () => {
    const result = run(
      inputFor({
        ...JOEL,
        declared: '4000.00',
        verified: '4000.00',
        report: bureau({ ...JOEL.report, monthlyObligations: '800.00' }),
      }),
    );
    expect(result.outcome).toBe('REFERRED');
    expect(result.recommendedTerms).toEqual({
      amount: null,
      tenorMonths: 24,
      note: 'Verified income supports less than the product minimum.',
    });
  });

  it('declines a score in the decline band with only DECLINE_SCORE_BAND', () => {
    const missed = bureau({ ...MARIA.report, recentMissedPayment: true, creditHistoryYears: 0, fileDepth: 'none', monthlyObligations: '40000.00' });
    const result = run(inputFor({ ...MARIA, report: missed, employmentType: 'self_employed' }));
    expect(result.score).toBe(552 + 0 - 10 - 35 + 0 - 40);
    expect(result.grade).toBe('E');
    expect(result.outcome).toBe('AUTO_DECLINED');
    expect(result.reasonCodes).toEqual(['DECLINE_SCORE_BAND']);
    expect(result.recommendedTerms).toBeNull();
  });

  it('records the decline band as a band rule that fails, never as a referral trigger, and lists every other rule as not evaluated', () => {
    const missed = bureau({ ...MARIA.report, recentMissedPayment: true, creditHistoryYears: 0, fileDepth: 'none', monthlyObligations: '40000.00' });
    const { rules } = run(inputFor({ ...MARIA, report: missed, employmentType: 'self_employed' }));
    expect(rules.find((entry) => entry.id === 'decline_band')).toMatchObject({ kind: 'band', result: 'fail', value: '467' });
    expect(rules.filter((entry) => entry.kind === 'band')).toHaveLength(1);
    expect(rules.filter((entry) => entry.kind === 'trigger').every((entry) => entry.result === 'not_evaluated')).toBe(true);
    expect(rules.map((entry) => entry.id)).toEqual([
      'age', 'sanctions', 'existing_default', 'decline_band', 'dti', 'income_mismatch', 'thin_file',
      'above_auto_limit', 'refer_band', 'bureau_unavailable', 'kyc_aml_unavailable', 'identity_verified',
    ]);
  });

  it('gives JSON-safe results that survive a round trip', () => {
    const result = run(inputFor(JOEL));
    expect(JSON.parse(JSON.stringify(result))).toEqual(result);
  });

  it('is deterministic', () => {
    expect(run(inputFor(JOEL))).toEqual(run(inputFor(JOEL)));
  });
});

describe('replay', () => {
  const versions: VersionsView = { product: 'Personal loan v1', ruleSet: 'Rule set v1', scorecard: 'Scorecard v1', engine: ENGINE_VERSION };

  function storedFor(persona: Persona): StoredDecision {
    const input = inputFor(persona);
    const parts = toStoredParts(run(input));
    return {
      engineVersion: parts.engineVersion,
      outcome: parts.outcome,
      score: parts.score,
      grade: parts.grade,
      reasonCodes: parts.reasonCodes,
      inputs: input.application,
      serviceResults: input.services,
      evaluation: { recommendedTerms: parts.evaluation.recommendedTerms },
      versions,
    };
  }

  it('matches an untouched record, comparing reason codes as a set', () => {
    const stored = storedFor(JOEL);
    const result = replay({ ...stored, reasonCodes: ['REF_SCORE_BAND', 'REF_THIN_FILE'] }, ruleSet, scorecard, product);
    expect(result.matches).toBe(true);
    expect(result.differences).toEqual([]);
    expect(result.replayed).toMatchObject({ outcome: 'REFERRED', score: 612, grade: 'C', recommendedAmount: '160000.00' });
    expect(result.versions).toEqual(versions);
    expect(result.cannotReplayReason).toBeNull();
  });

  it('replays a stored outage without calling any service', () => {
    const input = inputFor(MARIA, { creditBureau: down('outage') });
    const parts = toStoredParts(run(input));
    const result = replay(
      {
        engineVersion: parts.engineVersion,
        outcome: parts.outcome,
        score: parts.score,
        grade: parts.grade,
        reasonCodes: parts.reasonCodes,
        inputs: input.application,
        serviceResults: input.services,
        evaluation: { recommendedTerms: parts.evaluation.recommendedTerms },
        versions,
      },
      ruleSet,
      scorecard,
      product,
    );
    expect(result.matches).toBe(true);
  });

  it('lists each tampered field with the stored and replayed values', () => {
    const stored = storedFor(JOEL);
    const result = replay({ ...stored, outcome: 'AUTO_APPROVED', score: 700, reasonCodes: [] }, ruleSet, scorecard, product);
    expect(result.matches).toBe(false);
    expect(result.differences).toEqual([
      { field: 'outcome', stored: 'AUTO_APPROVED', replayed: 'REFERRED' },
      { field: 'score', stored: '700', replayed: '612' },
      { field: 'reasonCodes', stored: 'none', replayed: 'REF_SCORE_BAND, REF_THIN_FILE' },
    ]);
  });

  it('reports cannot replay, never a match, for an unknown engine version', () => {
    const result = replay({ ...storedFor(JOEL), engineVersion: 'engine-v0' }, ruleSet, scorecard, product);
    expect(result.matches).toBe(false);
    expect(result.replayed).toBeNull();
    expect(result.cannotReplayReason).toContain('engine-v0');
    expect(result.differences).toEqual([]);
  });
});
