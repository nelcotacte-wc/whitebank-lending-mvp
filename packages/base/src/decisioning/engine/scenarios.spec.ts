import type { CreditBureauReport, KycAmlResult } from '@whitebank-lending-mvp/contracts';
import {
  DecisionOutcome,
  formatPercent,
  NO_RECOMMENDED_AMOUNT_NOTE,
  REASON_CODES,
  ReasonCode,
  renderReason,
  type DecisionGrade,
  type ServiceUnavailableCause,
} from '@whitebank-lending-mvp/core';
import {
  SEED_PERSONAL_LOAN_V1,
  SEED_RULE_SET_V1_DEFINITION,
  SEED_SCORECARD_V1_DEFINITION,
} from '../../seed/seed-data';
import {
  bandForScore,
  decide,
  ENGINE_VERSION,
  gradeForScore,
  replay,
  toStoredParts,
  type BureauOutcome,
  type DecisionInput,
  type DecisionResult,
  type KycAmlOutcome,
  type StoredDecision,
  type Unavailable,
} from './index';

// Scenarios of specs/automated-decision/spec.md at engine level, with the
// bureau and KYC/AML fixture values of specs/simulated-services/spec.md and
// rule set v1, scorecard v1 and product v1 from the seed data.

const RULE_SET = SEED_RULE_SET_V1_DEFINITION;
const SCORECARD = SEED_SCORECARD_V1_DEFINITION;
const PRODUCT = {
  minAmount: SEED_PERSONAL_LOAN_V1.minAmount,
  autoApprovalLimit: SEED_PERSONAL_LOAN_V1.autoApprovalLimit,
};
const DECISION_DATE = '2026-11-28';

type Employment = 'employed' | 'self_employed';

const bureauReport = (overrides: Partial<CreditBureauReport> = {}): CreditBureauReport => ({
  simulated: true,
  provider: 'Simulated credit bureau',
  reference: 'SIM-CB-TEST',
  producedAt: '2026-11-28T00:00:00.000Z',
  fileDepth: 'full',
  tradeLines: 6,
  creditHistoryYears: 7,
  existingDefault: false,
  recentMissedPayment: false,
  monthlyObligations: '12000.00',
  ...overrides,
});

const kycClear = (): KycAmlResult => ({
  simulated: true,
  provider: 'Simulated KYC/AML screening',
  reference: 'SIM-KYC-TEST',
  producedAt: '2026-11-28T00:00:00.000Z',
  identityVerified: true,
  sanctionsMatch: null,
});

const kycMatch = (): KycAmlResult => ({
  ...kycClear(),
  sanctionsMatch: { list: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' },
});

const available = <T>(result: T) => ({ status: 'available', result }) as const;
const unavailable = (cause: ServiceUnavailableCause = 'outage'): Unavailable => ({
  status: 'unavailable',
  cause,
  simulated: true,
  provider: 'Simulated Service',
  at: '2026-11-28T00:00:00.000Z',
});

interface Persona {
  readonly ageYears: number;
  readonly employmentType: Employment;
  readonly bureau: CreditBureauReport;
  readonly kyc: KycAmlResult;
}

// Ages on 2026-11-28 from the seeded dates of birth; employment from the seed.
const PERSONAS = {
  maria: {
    ageYears: 36,
    employmentType: 'employed',
    bureau: bureauReport({ fileDepth: 'full', tradeLines: 6, creditHistoryYears: 7, monthlyObligations: '12000.00' }),
    kyc: kycClear(),
  },
  joel: {
    ageYears: 30,
    employmentType: 'employed',
    bureau: bureauReport({ fileDepth: 'thin', tradeLines: 1, creditHistoryYears: 0, monthlyObligations: '12000.00' }),
    kyc: kycClear(),
  },
  ramon: {
    ageYears: 44,
    employmentType: 'self_employed',
    bureau: bureauReport({ fileDepth: 'full', tradeLines: 4, creditHistoryYears: 9, monthlyObligations: '18000.00' }),
    kyc: kycMatch(),
  },
  liza: {
    ageYears: 38,
    employmentType: 'employed',
    bureau: bureauReport({ fileDepth: 'full', tradeLines: 5, creditHistoryYears: 6, monthlyObligations: '10000.00' }),
    kyc: kycClear(),
  },
  nico: {
    ageYears: 47,
    employmentType: 'employed',
    bureau: bureauReport({ fileDepth: 'full', tradeLines: 8, creditHistoryYears: 10, monthlyObligations: '21500.00' }),
    kyc: kycClear(),
  },
  rafael: {
    ageYears: 51,
    employmentType: 'self_employed',
    bureau: bureauReport({ fileDepth: 'full', tradeLines: 7, creditHistoryYears: 12, monthlyObligations: '15000.00' }),
    kyc: kycClear(),
  },
} as const satisfies Record<string, Persona>;

type PersonaKey = keyof typeof PERSONAS;

interface Request {
  readonly amount: string;
  readonly tenorMonths: number;
  readonly declared: string;
  readonly verified: string;
}

const REQUESTS = {
  maria: { amount: '150000.00', tenorMonths: 24, declared: '85000.00', verified: '85000.00' },
  joel: { amount: '200000.00', tenorMonths: 24, declared: '40000.00', verified: '40000.00' },
  ramon: { amount: '100000.00', tenorMonths: 12, declared: '70000.00', verified: '70000.00' },
  liza: { amount: '180000.00', tenorMonths: 24, declared: '60000.00', verified: '50000.00' },
  nico: { amount: '150000.00', tenorMonths: 24, declared: '50000.00', verified: '50000.00' },
  rafael: { amount: '500000.00', tenorMonths: 36, declared: '120000.00', verified: '120000.00' },
} as const satisfies Record<PersonaKey, Request>;

interface Overrides {
  readonly request?: Partial<Request>;
  readonly ageYears?: number;
  readonly employmentType?: Employment;
  readonly bureau?: BureauOutcome;
  readonly bureauReport?: Partial<CreditBureauReport>;
  readonly kyc?: KycAmlOutcome;
}

function inputFor(who: PersonaKey, overrides: Overrides = {}): DecisionInput {
  const persona: Persona = PERSONAS[who];
  const request: Request = { ...REQUESTS[who], ...overrides.request };
  return {
    application: {
      amount: request.amount,
      tenorMonths: request.tenorMonths,
      declaredMonthlyIncome: request.declared,
      verifiedMonthlyIncome: request.verified,
      employmentType: overrides.employmentType ?? persona.employmentType,
      ageYears: overrides.ageYears ?? persona.ageYears,
      decisionDate: DECISION_DATE,
    },
    services: {
      creditBureau: overrides.bureau ?? available({ ...persona.bureau, ...overrides.bureauReport }),
      kycAml: overrides.kyc ?? available(persona.kyc),
    },
  };
}

const run = (input: DecisionInput): DecisionResult => decide(input, RULE_SET, SCORECARD, PRODUCT);
const decideFor = (who: PersonaKey, overrides: Overrides = {}): DecisionResult => run(inputFor(who, overrides));
const sorted = (codes: readonly string[]): string[] => [...codes].sort();
const textOf = (result: DecisionResult): string[] => result.reasons.map((reason) => renderReason(reason));

describe('automated-decision: outcome for each seeded applicant', () => {
  const table: {
    name: string;
    who: PersonaKey;
    outcome: DecisionOutcome;
    score: number | null;
    grade: DecisionGrade | null;
    codes: string[];
  }[] = [
    { name: 'Maria Santos', who: 'maria', outcome: 'AUTO_APPROVED', score: 742, grade: 'A', codes: [] },
    { name: 'Joel Reyes', who: 'joel', outcome: 'REFERRED', score: 612, grade: 'C', codes: ['REF_SCORE_BAND', 'REF_THIN_FILE'] },
    { name: 'Ramon Cruz', who: 'ramon', outcome: 'AUTO_DECLINED', score: null, grade: null, codes: ['KO_SANCTIONS'] },
    { name: 'Liza Navarro', who: 'liza', outcome: 'REFERRED', score: 732, grade: 'B', codes: ['REF_INCOME_MISMATCH'] },
    { name: 'Nico Villareal', who: 'nico', outcome: 'REFERRED', score: 707, grade: 'B', codes: ['REF_DTI'] },
    { name: 'Rafael Gomez', who: 'rafael', outcome: 'REFERRED', score: 722, grade: 'B', codes: ['REF_ABOVE_AUTO_LIMIT'] },
  ];

  it.each(table)('$name is decided as in the outcome table', ({ who, outcome, score, grade, codes }) => {
    const result = decideFor(who);

    expect(result.outcome).toBe(outcome);
    expect(result.score).toBe(score);
    expect(result.grade).toBe(grade);
    expect(sorted(result.reasonCodes)).toEqual(sorted(codes));
  });

  it('F1, Maria Santos is auto-approved with score 742, grade A and no reason codes', () => {
    const result = decideFor('maria');

    expect(result.outcome).toBe(DecisionOutcome.AutoApproved);
    expect(result.score).toBe(742);
    expect(result.grade).toBe('A');
    expect(result.reasonCodes).toEqual([]);
    expect(result.reasons).toEqual([]);
  });

  it('F2, Joel Reyes is referred with score 612, grade C, REF_THIN_FILE and REF_SCORE_BAND', () => {
    const result = decideFor('joel');

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.score).toBe(612);
    expect(result.grade).toBe('C');
    expect(sorted(result.reasonCodes)).toEqual(['REF_SCORE_BAND', 'REF_THIN_FILE']);
  });

  it('stamps the engine version on every result', () => {
    expect(decideFor('maria').engineVersion).toBe(ENGINE_VERSION);
    expect(decideFor('ramon').engineVersion).toBe(ENGINE_VERSION);
  });

  it('decides the same input to the same result every time', () => {
    const input = inputFor('joel');

    expect(run(input)).toEqual(run(input));
  });

  it('does not change the input it is given', () => {
    const input = inputFor('joel');
    const before = JSON.stringify(input);

    run(input);

    expect(JSON.stringify(input)).toBe(before);
  });
});

describe('automated-decision: knockouts run before any score', () => {
  it('Sanctions match declines without a score', () => {
    const result = decideFor('ramon');

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.KoSanctions]);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
    expect(result.scoreBreakdown).toBeNull();
    expect(result.recommendedTerms).toBeNull();
    expect(textOf(result)).toEqual(['Possible match on the simulated sanctions list.']);
  });

  it('Age outside 21 to 65: a 20-year-old is declined with KO_AGE and not scored', () => {
    const result = decideFor('maria', { ageYears: 20 });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.KoAge]);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
    expect(result.scoreBreakdown).toBeNull();
  });

  it.each([
    { age: 20, knocked: true },
    { age: 21, knocked: false },
    { age: 65, knocked: false },
    { age: 66, knocked: true },
  ])('Age outside 21 to 65: age $age fails the age knockout is $knocked', ({ age, knocked }) => {
    const result = decideFor('maria', { ageYears: age });

    expect(result.reasonCodes.includes(ReasonCode.KoAge)).toBe(knocked);
    expect(result.score === null).toBe(knocked);
  });

  it('Age outside 21 to 65: the reason names the age and the allowed range', () => {
    const result = decideFor('maria', { ageYears: 66 });

    expect(textOf(result)).toEqual(['Age 66 is outside the allowed range of 21 to 65.']);
  });

  it('Existing default on the bureau report declines with KO_EXISTING_DEFAULT and no score', () => {
    const result = decideFor('maria', { bureauReport: { existingDefault: true } });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.KoExistingDefault]);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
    expect(result.recommendedTerms).toBeNull();
  });

  it('Several knockouts fail: age 66 with a sanctions match gives both KO_AGE and KO_SANCTIONS', () => {
    const result = decideFor('ramon', { ageYears: 66 });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(sorted(result.reasonCodes)).toEqual(['KO_AGE', 'KO_SANCTIONS']);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
  });

  it('Several knockouts fail: all three knockouts give one reason code each', () => {
    const result = decideFor('ramon', { ageYears: 19, bureauReport: { existingDefault: true } });

    expect(sorted(result.reasonCodes)).toEqual(['KO_AGE', 'KO_EXISTING_DEFAULT', 'KO_SANCTIONS']);
    expect(result.reasons).toHaveLength(3);
  });

  it('a knocked-out application is not scored even when its bureau data would score A', () => {
    const result = decideFor('maria', { kyc: available(kycMatch()) });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
  });
});

describe('automated-decision: the score comes from the scorecard version in force', () => {
  it("Maria Santos's score breakdown reads base 552, history +70, full file +45, DTI 14.1% +45, employed +30, no missed payment 0, total 742", () => {
    const breakdown = decideFor('maria').scoreBreakdown;

    expect(breakdown).not.toBeNull();
    const lines = Object.fromEntries((breakdown?.lines ?? []).map((line) => [line.key, line]));
    expect(lines['base']?.points).toBe(552);
    expect(lines['credit_history']?.points).toBe(70);
    expect(lines['credit_history']?.detail).toContain('7 years');
    expect(lines['file_depth']?.points).toBe(45);
    expect(lines['debt_to_income']?.points).toBe(45);
    expect(lines['debt_to_income']?.detail).toBe('14.1%');
    expect(lines['employment']?.points).toBe(30);
    expect(lines['recent_missed_payment']?.points).toBe(0);
    expect(breakdown?.total).toBe(742);
  });

  it("Maria Santos's score breakdown has exactly six lines and the lines add up to the total", () => {
    const breakdown = decideFor('maria').scoreBreakdown;

    expect(breakdown?.lines).toHaveLength(6);
    expect(breakdown?.lines.reduce((sum, line) => sum + line.points, 0)).toBe(breakdown?.total);
  });

  it('Maria Santos with debt-to-income of 14.1% has the exact ratio held as a decimal string', () => {
    const result = decideFor('maria');

    expect(typeof result.derived.debtToIncome).toBe('string');
    expect(formatPercent(result.derived.debtToIncome as string)).toBe('14.1%');
  });

  it.each([
    { score: 742, grade: 'A' },
    { score: 707, grade: 'B' },
    { score: 612, grade: 'C' },
    { score: 577, grade: 'D' },
  ])('Grade cut-offs: score $score is grade $grade', ({ score, grade }) => {
    expect(gradeForScore(score, RULE_SET.grades)).toBe(grade);
  });

  it.each([
    { score: 740, grade: 'A' },
    { score: 739, grade: 'B' },
    { score: 700, grade: 'B' },
    { score: 699, grade: 'C' },
    { score: 600, grade: 'C' },
    { score: 599, grade: 'D' },
    { score: 560, grade: 'D' },
    { score: 559, grade: 'E' },
  ])('Grade cut-offs: the cut-off edge $score is grade $grade', ({ score, grade }) => {
    expect(gradeForScore(score, RULE_SET.grades)).toBe(grade);
  });

  it('Grade cut-offs: the grades reported for Maria, Nico and Joel come from their scores', () => {
    expect([decideFor('maria').grade, decideFor('nico').grade, decideFor('joel').grade]).toEqual(['A', 'B', 'C']);
  });

  it('a recent missed payment takes 40 points off the score', () => {
    const clean = decideFor('maria').score;
    const missed = decideFor('maria', { bureauReport: { recentMissedPayment: true } }).score;

    expect((clean ?? 0) - (missed ?? 0)).toBe(40);
  });

  it('credit history counts at most 8 years', () => {
    const eight = decideFor('maria', { bureauReport: { creditHistoryYears: 8 } }).score;
    const twenty = decideFor('maria', { bureauReport: { creditHistoryYears: 20 } }).score;

    expect(twenty).toBe(eight);
  });

  it('self-employed earns no employment points', () => {
    const employed = decideFor('maria').score;
    const selfEmployed = decideFor('maria', { employmentType: 'self_employed' }).score;

    expect((employed ?? 0) - (selfEmployed ?? 0)).toBe(30);
  });
});

describe('automated-decision: a score in the decline band declines the application', () => {
  // Full file, 2 years (+20), debt-to-income 36% (0), self-employed (0), recent missed payment (-40): 577.
  const declineBand: Overrides = {
    employmentType: 'self_employed',
    bureauReport: { creditHistoryYears: 2, monthlyObligations: '18000.00', recentMissedPayment: true },
    request: { declared: '50000.00', verified: '50000.00', amount: '100000.00' },
  };

  it('Score in the decline band: inputs giving 577 decline with DECLINE_SCORE_BAND and grade D', () => {
    const result = decideFor('maria', declineBand);

    expect(result.score).toBe(577);
    expect(result.grade).toBe('D');
    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.DeclineScoreBand]);
    expect(result.recommendedTerms).toBeNull();
    expect(textOf(result)).toEqual(['Score 577 is below the minimum of 600.']);
  });

  it('Score in the decline band: the decline stands whatever the triggers, so an amount above the limit adds no referral', () => {
    const result = decideFor('maria', { ...declineBand, request: { ...declineBand.request, amount: '400000.00' } });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.DeclineScoreBand]);
  });

  it('Score in the decline band: a KYC/AML outage does not turn the decline into a referral', () => {
    const result = decideFor('maria', { ...declineBand, kyc: unavailable() });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.DeclineScoreBand]);
  });

  it.each([
    { score: 599, band: 'decline' },
    { score: 600, band: 'refer' },
    { score: 699, band: 'refer' },
    { score: 700, band: 'approve' },
  ])('Band boundaries: score $score is in the $band band', ({ score, band }) => {
    expect(bandForScore(score, RULE_SET.bands)).toBe(band);
  });

  it('Band boundaries: the extremes 0 and 1000 fall in the decline and approve bands', () => {
    expect(bandForScore(0, RULE_SET.bands)).toBe('decline');
    expect(bandForScore(1000, RULE_SET.bands)).toBe('approve');
  });
});

describe('automated-decision: referral triggers refer a scored application', () => {
  it('Debt-to-income above 40%: Nico Villareal is referred with REF_DTI and the reason "Debt-to-income 43% is above 40."', () => {
    const result = decideFor('nico');

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefDti]);
    expect(textOf(result)).toEqual(['Debt-to-income 43% is above 40%.']);
  });

  it('Debt-to-income of exactly 40% is not a trigger (obligations 20000.00, verified 50000.00)', () => {
    const result = decideFor('maria', {
      bureauReport: { monthlyObligations: '20000.00' },
      request: { declared: '50000.00', verified: '50000.00' },
    });

    expect(result.reasonCodes).not.toContain(ReasonCode.RefDti);
    expect(result.rules.find((rule) => rule.id === 'dti')?.result).toBe('pass');
  });

  it('Debt-to-income of 40.01% is a trigger (obligations 20005.00, verified 50000.00)', () => {
    const result = decideFor('maria', {
      bureauReport: { monthlyObligations: '20005.00' },
      request: { declared: '50000.00', verified: '50000.00' },
    });

    expect(result.reasonCodes).toContain(ReasonCode.RefDti);
  });

  it('Debt-to-income is computed exactly: one centavo above 40% of income is a trigger', () => {
    const result = decideFor('maria', {
      bureauReport: { monthlyObligations: '20000.01' },
      request: { declared: '50000.00', verified: '50000.00' },
    });

    expect(result.reasonCodes).toContain(ReasonCode.RefDti);
  });

  it('Income difference of exactly 15% is not a trigger: Liza Navarro at declared 57500.00, verified 50000.00 is auto-approved', () => {
    const result = decideFor('liza', { request: { declared: '57500.00' } });

    expect(result.outcome).toBe(DecisionOutcome.AutoApproved);
    expect(result.reasonCodes).not.toContain(ReasonCode.RefIncomeMismatch);
    expect(result.reasonCodes).toEqual([]);
  });

  it('Income difference above 15%: declared 57500.01 against verified 50000.00 refers with REF_INCOME_MISMATCH', () => {
    const result = decideFor('liza', { request: { declared: '57500.01' } });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefIncomeMismatch]);
  });

  it('Income difference of exactly 15% below verified income (declared 42500.00) is not a trigger', () => {
    const result = decideFor('liza', { request: { declared: '42500.00' } });

    expect(result.reasonCodes).not.toContain(ReasonCode.RefIncomeMismatch);
  });

  it('Income difference above 15% below verified income (declared 42499.99) is a trigger', () => {
    const result = decideFor('liza', { request: { declared: '42499.99' } });

    expect(result.reasonCodes).toContain(ReasonCode.RefIncomeMismatch);
  });

  it('Amount on the auto-approval limit: Maria Santos for 300000.00 is auto-approved', () => {
    const result = decideFor('maria', { request: { amount: '300000.00' } });

    expect(result.outcome).toBe(DecisionOutcome.AutoApproved);
    expect(result.reasonCodes).toEqual([]);
  });

  it('Amount above the auto-approval limit: Maria Santos for 300000.01 is referred with REF_ABOVE_AUTO_LIMIT', () => {
    const result = decideFor('maria', { request: { amount: '300000.01' } });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefAboveAutoLimit]);
  });

  it('a thin file refers even when the score is in the approve band', () => {
    const result = decideFor('maria', { bureauReport: { fileDepth: 'thin', tradeLines: 2, creditHistoryYears: 8 } });

    expect(result.score).toBeGreaterThanOrEqual(700);
    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefThinFile]);
    expect(textOf(result)).toEqual(['Thin credit bureau file: 2 trade lines.']);
  });

  it('several triggers each give their own reason code', () => {
    const result = decideFor('rafael', {
      request: { declared: '150000.00', verified: '120000.00' },
      bureauReport: { monthlyObligations: '60000.00' },
    });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(sorted(result.reasonCodes)).toEqual(
      sorted(['REF_ABOVE_AUTO_LIMIT', 'REF_DTI', 'REF_INCOME_MISMATCH', 'REF_SCORE_BAND']),
    );
  });
});

describe('automated-decision: every decline and referral carries readable reason codes', () => {
  it("Joel Reyes's reasons read plainly", () => {
    const text = textOf(decideFor('joel'));

    expect(text).toContain('Thin credit bureau file: 1 trade line.');
    expect(text).toContain('Score 612 is in the referral band (600–699).');
    expect(text).toHaveLength(2);
  });

  const everyServiceState: { label: string; bureau: BureauOutcome | null; kyc: KycAmlOutcome | null }[] = [
    { label: 'both available', bureau: null, kyc: null },
    { label: 'bureau outage', bureau: unavailable('outage'), kyc: null },
    { label: 'bureau timeout', bureau: unavailable('timeout'), kyc: null },
    { label: 'KYC/AML outage', bureau: null, kyc: unavailable('outage') },
    { label: 'KYC/AML timeout', bureau: null, kyc: unavailable('timeout') },
    { label: 'both outage', bureau: unavailable('outage'), kyc: unavailable('outage') },
    { label: 'bureau timeout and KYC/AML outage', bureau: unavailable('timeout'), kyc: unavailable('outage') },
  ];
  const personas = Object.keys(PERSONAS) as PersonaKey[];
  const ages = [undefined, 20, 66];
  const defaults = [false, true];

  const grid = personas.flatMap((who) =>
    everyServiceState.flatMap((state) =>
      ages.flatMap((ageYears) =>
        defaults.map((existingDefault) => ({
          label: `${who} / ${state.label} / age ${ageYears ?? 'seeded'} / default ${existingDefault}`,
          who,
          ageYears,
          existingDefault,
          state,
        })),
      ),
    ),
  );

  it('No decline or referral without a reason: every outcome across seeded applicants, service states, ages and defaults', () => {
    const offenders: string[] = [];
    for (const { label, who, ageYears, existingDefault, state } of grid) {
      const result = decideFor(who, {
        ...(ageYears === undefined ? {} : { ageYears }),
        bureauReport: { existingDefault },
        ...(state.bureau ? { bureau: state.bureau } : {}),
        ...(state.kyc ? { kyc: state.kyc } : {}),
      });
      const fromList = result.reasonCodes.every((code) => REASON_CODES.includes(code));
      const mirrored = result.reasons.map((reason) => reason.code).join() === result.reasonCodes.join();
      const worded = textOf(result).every((line) => line.trim().length > 0);
      const reasonsOk =
        result.outcome === DecisionOutcome.AutoApproved ? result.reasonCodes.length === 0 : result.reasonCodes.length > 0;
      if (!(fromList && mirrored && worded && reasonsOk)) offenders.push(label);
    }

    expect(grid.length).toBeGreaterThan(200);
    expect(offenders).toEqual([]);
  });

  it('an outage never approves: no unavailable-service state ends AUTO_APPROVED', () => {
    const approved = grid.filter(({ who, ageYears, existingDefault, state }) => {
      if (!state.bureau && !state.kyc) return false;
      const result = decideFor(who, {
        ...(ageYears === undefined ? {} : { ageYears }),
        bureauReport: { existingDefault },
        ...(state.bureau ? { bureau: state.bureau } : {}),
        ...(state.kyc ? { kyc: state.kyc } : {}),
      });
      return result.outcome === DecisionOutcome.AutoApproved;
    });

    expect(approved.map((entry) => entry.label)).toEqual([]);
  });

  it('every decline has no recommended terms and every approval or referral has some', () => {
    for (const who of Object.keys(PERSONAS) as PersonaKey[]) {
      const result = decideFor(who);
      if (result.outcome === DecisionOutcome.AutoDeclined) expect(result.recommendedTerms).toBeNull();
      else expect(result.recommendedTerms).not.toBeNull();
    }
  });
});

describe('automated-decision: approved and referred decisions recommend terms', () => {
  it("Joel Reyes's recommended terms are 160000.00 over 24 months", () => {
    const terms = decideFor('joel').recommendedTerms;

    expect(terms?.amount).toBe('160000.00');
    expect(terms?.tenorMonths).toBe(24);
    expect(terms?.note).toBeNull();
  });

  it('Requested amount is lower than the income allows: Maria Santos gets 150000.00 over 24 months', () => {
    const terms = decideFor('maria').recommendedTerms;

    expect(terms?.amount).toBe('150000.00');
    expect(terms?.tenorMonths).toBe(24);
  });

  it('Income too low for the product minimum: verified 4000.00 recommends no amount and says so', () => {
    const result = decideFor('joel', {
      request: { declared: '4000.00', verified: '4000.00' },
      bureauReport: { monthlyObligations: '0.00' },
    });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.recommendedTerms?.amount).toBeNull();
    expect(result.recommendedTerms?.note).toBe('Verified income supports less than the product minimum.');
    expect(result.recommendedTerms?.note).toBe(NO_RECOMMENDED_AMOUNT_NOTE);
    expect(result.recommendedTerms?.tenorMonths).toBe(24);
  });

  it('verified income of 5000.00 supports exactly the product minimum of 20000.00 and recommends it', () => {
    const result = decideFor('joel', {
      request: { declared: '5000.00', verified: '5000.00' },
      bureauReport: { monthlyObligations: '0.00' },
    });

    expect(result.recommendedTerms?.amount).toBe('20000.00');
    expect(result.recommendedTerms?.note).toBeNull();
  });

  it('verified income of 4999.99 supports less than the product minimum', () => {
    const result = decideFor('joel', {
      request: { declared: '4999.99', verified: '4999.99' },
      bureauReport: { monthlyObligations: '0.00' },
    });

    expect(result.recommendedTerms?.amount).toBeNull();
    expect(result.recommendedTerms?.note).toBe(NO_RECOMMENDED_AMOUNT_NOTE);
  });

  it('the income-based amount is rounded down to the nearest 10000.00', () => {
    const result = decideFor('joel', { request: { declared: '41999.99', verified: '41999.99' } });

    expect(result.recommendedTerms?.amount).toBe('160000.00');
  });

  it('the recommended tenor is the requested tenor', () => {
    const result = decideFor('rafael');

    expect(result.recommendedTerms?.tenorMonths).toBe(36);
  });

  it('AUTO_DECLINED decisions have no recommended terms', () => {
    expect(decideFor('ramon').recommendedTerms).toBeNull();
  });
});

describe('automated-decision: a service outage never approves and never invents a score', () => {
  it('Bureau outage refers a clean applicant: Maria Santos has no score, no grade and the outage reason', () => {
    const result = decideFor('maria', { bureau: unavailable('outage') });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefBureauUnavailable]);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
    expect(result.scoreBreakdown).toBeNull();
    expect(textOf(result)).toEqual(['Credit bureau unavailable (simulated outage): routed to manual review.']);
  });

  it('Bureau timeout behaves like an outage and is recorded as a timeout', () => {
    const result = decideFor('maria', { bureau: unavailable('timeout') });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefBureauUnavailable]);
    expect(result.score).toBeNull();
    expect(textOf(result)).toEqual(['Credit bureau unavailable (simulated timeout): routed to manual review.']);
  });

  it('Bureau outage still declines a sanctions match: Ramon Cruz gets KO_SANCTIONS and is not scored', () => {
    const result = decideFor('ramon', { bureau: unavailable('outage') });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.KoSanctions]);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
  });

  it('Bureau outage still declines an applicant who is too old', () => {
    const result = decideFor('maria', { bureau: unavailable('outage'), ageYears: 66 });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.KoAge]);
  });

  it('KYC/AML outage blocks approval: Maria Santos is referred with score 742 and grade A from the bureau data', () => {
    const result = decideFor('maria', { kyc: unavailable('outage') });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(result.reasonCodes).toEqual([ReasonCode.RefKycAmlUnavailable]);
    expect(result.score).toBe(742);
    expect(result.grade).toBe('A');
  });

  it('KYC/AML outage still declines an existing default seen on the bureau report', () => {
    const result = decideFor('maria', { kyc: unavailable('outage'), bureauReport: { existingDefault: true } });

    expect(result.outcome).toBe(DecisionOutcome.AutoDeclined);
    expect(result.reasonCodes).toEqual([ReasonCode.KoExistingDefault]);
  });

  it('KYC/AML timeout is worded as a timeout', () => {
    const result = decideFor('maria', { kyc: unavailable('timeout') });

    expect(textOf(result)).toEqual(['KYC/AML screening unavailable (simulated timeout): routed to manual review.']);
  });

  it('both services unavailable refers with both unavailable reason codes and no score', () => {
    const result = decideFor('maria', { bureau: unavailable('outage'), kyc: unavailable('timeout') });

    expect(result.outcome).toBe(DecisionOutcome.Referred);
    expect(sorted(result.reasonCodes)).toEqual(['REF_BUREAU_UNAVAILABLE', 'REF_KYC_AML_UNAVAILABLE']);
    expect(result.score).toBeNull();
    expect(result.grade).toBeNull();
  });

  it('a bureau outage keeps the triggers it can still evaluate: an amount above the limit is added to the referral', () => {
    const result = decideFor('maria', { bureau: unavailable('outage'), request: { amount: '300000.01' } });

    expect(sorted(result.reasonCodes)).toEqual(['REF_ABOVE_AUTO_LIMIT', 'REF_BUREAU_UNAVAILABLE']);
  });

  it('a bureau outage still recommends terms from verified income', () => {
    const result = decideFor('maria', { bureau: unavailable('outage') });

    expect(result.recommendedTerms?.amount).toBe('150000.00');
    expect(result.recommendedTerms?.tenorMonths).toBe(24);
  });

  it('the unavailable-service reason comes first', () => {
    const result = decideFor('maria', { bureau: unavailable('outage'), request: { amount: '300000.01' } });

    expect(result.reasonCodes[0]).toBe(ReasonCode.RefBureauUnavailable);
  });
});

describe('automated-decision: the decision can be stored and replayed', () => {
  const versions = { product: 'Personal loan v1', ruleSet: 'Rule set v1', scorecard: 'Scorecard v1', engine: ENGINE_VERSION };

  function storedFrom(input: DecisionInput): StoredDecision {
    const stored = toStoredParts(run(input));
    return {
      engineVersion: stored.engineVersion,
      outcome: stored.outcome,
      score: stored.score,
      grade: stored.grade,
      reasonCodes: stored.reasonCodes,
      inputs: input.application,
      serviceResults: input.services,
      evaluation: { recommendedTerms: stored.evaluation.recommendedTerms },
      versions,
    };
  }

  const replayOf = (stored: StoredDecision) => replay(stored, RULE_SET, SCORECARD, PRODUCT);

  it('toStoredParts keeps the scalar columns and the evaluation of the result', () => {
    const result = decideFor('joel');
    const stored = toStoredParts(result);

    expect(stored.outcome).toBe(result.outcome);
    expect(stored.score).toBe(612);
    expect(stored.grade).toBe('C');
    expect(stored.reasonCodes).toEqual(result.reasonCodes);
    expect(stored.engineVersion).toBe(ENGINE_VERSION);
    expect(stored.evaluation.recommendedTerms).toEqual(result.recommendedTerms);
    expect(stored.evaluation.reasons).toEqual(result.reasons);
    expect(stored.evaluation.scoreBreakdown).toEqual(result.scoreBreakdown);
  });

  it('toStoredParts survives a JSON round trip unchanged', () => {
    const stored = toStoredParts(decideFor('joel'));

    expect(JSON.parse(JSON.stringify(stored))).toEqual(stored);
  });

  it('Replay matches the stored decision: Joel Reyes replays to REFERRED, 612, C with the same reasons and terms', () => {
    const result = replayOf(storedFrom(inputFor('joel')));

    expect(result.matches).toBe(true);
    expect(result.differences).toEqual([]);
    expect(result.cannotReplayReason).toBeNull();
    expect(result.replayed).toMatchObject({
      outcome: 'REFERRED',
      score: 612,
      grade: 'C',
      recommendedAmount: '160000.00',
      recommendedTenorMonths: 24,
    });
    expect(sorted(result.replayed?.reasonCodes ?? [])).toEqual(['REF_SCORE_BAND', 'REF_THIN_FILE']);
    expect(result.versions).toEqual(versions);
  });

  it('Replay of an outage decision matches and replays the stored failure', () => {
    const result = replayOf(storedFrom(inputFor('maria', { bureau: unavailable('outage') })));

    expect(result.matches).toBe(true);
    expect(result.replayed).toMatchObject({ outcome: 'REFERRED', score: null, grade: null });
    expect(result.replayed?.reasonCodes).toEqual(['REF_BUREAU_UNAVAILABLE']);
  });

  it('Replay matches for a decline with no score and no terms', () => {
    const result = replayOf(storedFrom(inputFor('ramon')));

    expect(result.matches).toBe(true);
    expect(result.replayed).toMatchObject({ outcome: 'AUTO_DECLINED', score: null, recommendedAmount: null });
  });

  it('Replay matches regardless of the order of the stored reason codes', () => {
    const stored = storedFrom(inputFor('joel'));

    const result = replayOf({ ...stored, reasonCodes: [...stored.reasonCodes].reverse() });

    expect(result.matches).toBe(true);
  });

  it('Replay reports differences: a tampered stored outcome lists the outcome field with both values', () => {
    const stored = storedFrom(inputFor('joel'));

    const result = replayOf({ ...stored, outcome: DecisionOutcome.AutoApproved });

    expect(result.matches).toBe(false);
    expect(result.differences).toEqual([{ field: 'outcome', stored: 'AUTO_APPROVED', replayed: 'REFERRED' }]);
  });

  it('Replay reports differences: a fully tampered record lists each differing field', () => {
    const stored = storedFrom(inputFor('joel'));

    const result = replayOf({
      ...stored,
      outcome: DecisionOutcome.AutoApproved,
      score: 745,
      grade: 'A',
      reasonCodes: [],
      evaluation: { recommendedTerms: { amount: '200000.00', tenorMonths: 36, note: null } },
    });

    expect(result.matches).toBe(false);
    expect(result.differences.map((difference) => difference.field).sort()).toEqual(
      ['grade', 'outcome', 'reasonCodes', 'recommendedAmount', 'recommendedTenorMonths', 'score'].sort(),
    );
    expect(result.differences.find((difference) => difference.field === 'score')).toEqual({
      field: 'score',
      stored: '745',
      replayed: '612',
    });
    expect(result.differences.find((difference) => difference.field === 'reasonCodes')).toEqual({
      field: 'reasonCodes',
      stored: 'none',
      replayed: 'REF_SCORE_BAND, REF_THIN_FILE',
    });
    expect(result.replayed).toMatchObject({ outcome: 'REFERRED', score: 612, grade: 'C' });
  });

  it.each([
    { field: 'score', tamper: { score: 613 }, stored: '613', replayed: '612' },
    { field: 'grade', tamper: { grade: 'B' as const }, stored: 'B', replayed: 'C' },
    { field: 'reasonCodes', tamper: { reasonCodes: [ReasonCode.RefThinFile] }, stored: 'REF_THIN_FILE', replayed: 'REF_SCORE_BAND, REF_THIN_FILE' },
  ])('Replay reports differences: only the $field field differs when only $field is tampered', ({ field, tamper, stored, replayed }) => {
    const result = replayOf({ ...storedFrom(inputFor('joel')), ...tamper });

    expect(result.matches).toBe(false);
    expect(result.differences).toEqual([{ field, stored, replayed }]);
  });

  it('Replay reports differences: a tampered recommended amount is listed to the centavo', () => {
    const stored = storedFrom(inputFor('joel'));

    const result = replayOf({
      ...stored,
      evaluation: { recommendedTerms: { amount: '160000.01', tenorMonths: 24, note: null } },
    });

    expect(result.differences).toEqual([{ field: 'recommendedAmount', stored: '160000.01', replayed: '160000.00' }]);
  });

  it('Replay reports differences: a tampered stored input is caught because the outcome is recomputed from it', () => {
    const stored = storedFrom(inputFor('maria'));

    const result = replayOf({ ...stored, inputs: { ...stored.inputs, ageYears: 20 } });

    expect(result.matches).toBe(false);
    expect(result.differences.map((difference) => difference.field)).toContain('outcome');
  });

  it('Replay of an unknown engine version reports cannot replay, never a match', () => {
    const stored = storedFrom(inputFor('joel'));

    const result = replayOf({ ...stored, engineVersion: 'engine-v0' });

    expect(result.matches).toBe(false);
    expect(result.replayed).toBeNull();
    expect(result.differences).toEqual([]);
    expect(result.engineVersion).toBe('engine-v0');
    expect(result.cannotReplayReason).toContain('engine-v0');
  });

  it('Replay of an unknown engine version is never a match even when the stored values are what this engine would give', () => {
    const stored = storedFrom(inputFor('maria'));

    const result = replayOf({ ...stored, engineVersion: 'engine-v999' });

    expect(result.matches).toBe(false);
    expect(result.cannotReplayReason).not.toBeNull();
  });

  it('Replay of an empty engine version reports cannot replay', () => {
    const result = replayOf({ ...storedFrom(inputFor('maria')), engineVersion: '' });

    expect(result.matches).toBe(false);
    expect(result.replayed).toBeNull();
  });

  it('Replay does not depend on today: a stored 66-year-old stays declined whatever the clock says', () => {
    const stored = storedFrom(inputFor('maria', { ageYears: 66 }));

    const result = replayOf(stored);

    expect(result.matches).toBe(true);
    expect(result.replayed?.reasonCodes).toEqual(['KO_AGE']);
  });
});
