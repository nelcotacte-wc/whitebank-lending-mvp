import { Decimal } from 'decimal.js';
import type { LoanProductGradeRate } from '../products/loan-product-grade-rate.entity';
import type { LoanProduct } from '../products/loan-product.entity';
import type { RuleSetDefinition } from '../rule-sets/rule-set-definition';
import { SEED_RULE_SET_V1_DEFINITION, SEED_SCORECARD_V1_DEFINITION } from '../seed/seed-data';
import { toAdminCreditPolicyView } from './credit-policy.mapper';

const money = (value: string) => new Decimal(value);

const product = {
  code: 'PL',
  name: 'Personal loan',
  version: 1,
  minAmount: money('20000.00'),
  maxAmount: money('500000.00'),
  autoApprovalLimit: money('300000.00'),
  minTenorMonths: 6,
  maxTenorMonths: 36,
  processingFeeRate: money('2.0000'),
} as unknown as LoanProduct;
const rates = [
  { grade: 'B', monthlyAddOnRate: money('1.4000') },
  { grade: 'A', monthlyAddOnRate: money('1.2000') },
] as unknown as LoanProductGradeRate[];

describe('toAdminCreditPolicyView (admin-read-only-views: Credit policy response)', () => {
  it('projects only named fields, so an unknown key in a stored definition is not exposed', () => {
    const ruleSet = { ...SEED_RULE_SET_V1_DEFINITION, secretWeight: 9, bands: { ...SEED_RULE_SET_V1_DEFINITION.bands, hidden: 1 } } as unknown as RuleSetDefinition;
    const view = toAdminCreditPolicyView({
      product,
      gradeRates: rates,
      ruleSet: { version: 'v1', definition: ruleSet },
      scorecard: { version: 'v1', definition: { ...SEED_SCORECARD_V1_DEFINITION, extra: 5 } as never },
    });

    expect(JSON.stringify(view)).not.toMatch(/secretWeight|hidden|extra/);
    expect(Object.keys(view.ruleSet.bands).sort()).toEqual(['approveFromScore', 'referFromScore']);
    expect(Object.keys(view).sort()).toEqual(['product', 'ruleSet', 'scorecard']);
  });

  it('names the versions and gives money and rates as decimal strings, grades in order', () => {
    const view = toAdminCreditPolicyView({
      product,
      gradeRates: rates,
      ruleSet: { version: 'v1', definition: SEED_RULE_SET_V1_DEFINITION },
      scorecard: { version: 'v1', definition: SEED_SCORECARD_V1_DEFINITION },
    });

    expect(view.product.name).toBe('Personal loan v1');
    expect(view.ruleSet.name).toBe('Rule set v1');
    expect(view.scorecard.name).toBe('Scorecard v1');
    expect(view.product.minAmount).toBe('20000.00');
    expect(view.product.processingFeeRate).toBe('2.0000');
    expect(view.product.gradeRates).toEqual([
      { grade: 'A', monthlyRate: '1.2000' },
      { grade: 'B', monthlyRate: '1.4000' },
    ]);
  });

  it('gives each debt-to-income row its ratio bound as stored, and null for rows with no ratio bound', () => {
    const view = toAdminCreditPolicyView({
      product,
      gradeRates: rates,
      ruleSet: { version: 'v1', definition: SEED_RULE_SET_V1_DEFINITION },
      scorecard: { version: 'v1', definition: SEED_SCORECARD_V1_DEFINITION },
    });
    const dti = view.scorecard.factors.find((factor) => factor.label === 'Debt-to-income ratio');

    expect(dti?.points.map((line) => line.bound)).toEqual([
      { kind: 'below', value: '0.25' },
      { kind: 'below', value: '0.35' },
      { kind: 'below', value: '0.45' },
      { kind: 'from', value: '0.45' },
    ]);
    expect(dti?.points.map((line) => line.label)).toEqual(['Ratio below 0.25', 'Ratio below 0.35', 'Ratio below 0.45', 'Ratio 0.45 or above']);
    const others = view.scorecard.factors.filter((factor) => factor.label !== 'Debt-to-income ratio').flatMap((factor) => factor.points);
    expect(others.every((line) => line.bound === null)).toBe(true);
  });

  it('has no key fields on knockouts, triggers or factors', () => {
    const view = toAdminCreditPolicyView({
      product,
      gradeRates: rates,
      ruleSet: { version: 'v1', definition: SEED_RULE_SET_V1_DEFINITION },
      scorecard: { version: 'v1', definition: SEED_SCORECARD_V1_DEFINITION },
    });

    expect(view.ruleSet.knockouts.every((item) => Object.keys(item).join() === 'description')).toBe(true);
    expect(view.ruleSet.referralTriggers.every((item) => Object.keys(item).sort().join() === 'description,threshold')).toBe(true);
    expect(view.scorecard.factors.every((item) => Object.keys(item).sort().join() === 'label,points')).toBe(true);
  });
});
