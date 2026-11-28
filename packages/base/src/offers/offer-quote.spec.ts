import type { LoanQuote, ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { toDecimal } from '@whitebank-lending-mvp/core';
import { checkQuoteEcho, type OfferTerms, offerFromQuote, QuoteMismatchError, quoteRequestFor, readInstalments } from './offer-quote';

// loan-offer spec › "F2, Joel Reyes's offer": 120000.00 over 36 months, grade C, 1.6000 percent a month.
const terms: OfferTerms = {
  basis: 'approved_terms',
  approvalDecisionId: 'd-1',
  amount: toDecimal('120000.00'),
  tenorMonths: 36,
  grade: 'C',
  monthlyAddOnRate: toDecimal('1.6'),
  processingFeeRate: toDecimal('2'),
};

function line(instalmentNumber: number, instalment: string): ScheduleLine {
  return { instalmentNumber, dueDate: '2026-12-28', instalment, principalPart: '3333.33', interestPart: '1920.00' };
}

/** 35 regular instalments and a final one, as the core returns them. */
function schedule(count: number): ScheduleLine[] {
  return Array.from({ length: count }, (_unused, index) => line(index + 1, index + 1 === count ? '5253.45' : '5253.33'));
}

function quote(overrides: Partial<LoanQuote> = {}): LoanQuote {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-QT-0123456789abcdef',
    principal: '120000.00',
    tenorMonths: 36,
    monthlyAddOnRatePercent: '1.6000',
    processingFeeRatePercent: '2.0000',
    interest: '69120.00',
    totalOfPayments: '189120.00',
    processingFee: '2400.00',
    valueDate: '2026-11-28',
    maturityDate: '2029-11-28',
    schedule: schedule(36),
    ...overrides,
  };
}

describe('quoteRequestFor', () => {
  it('sends the principal to two places and the rates to four, as decimal strings', () => {
    expect(quoteRequestFor(terms)).toEqual({
      principal: '120000.00',
      tenorMonths: 36,
      monthlyAddOnRatePercent: '1.6000',
      processingFeeRatePercent: '2.0000',
    });
  });
});

describe('checkQuoteEcho', () => {
  const request = quoteRequestFor(terms);

  it('accepts a quote that echoes the terms', () => {
    expect(() => checkQuoteEcho(request, quote())).not.toThrow();
  });

  it('compares by value, so "1.6" and "120000" equal "1.6000" and "120000.00"', () => {
    expect(() => checkQuoteEcho(request, quote({ monthlyAddOnRatePercent: '1.6', principal: '120000' }))).not.toThrow();
  });

  it.each([
    ['principal', { principal: '120000.01' }],
    ['tenorMonths', { tenorMonths: 35 }],
    ['monthlyAddOnRatePercent', { monthlyAddOnRatePercent: '1.7000' }],
    ['processingFeeRatePercent', { processingFeeRatePercent: '2.5000' }],
    ['schedule', { schedule: schedule(35) }],
  ] as const)('refuses a quote whose %s differs, naming the field and no figure', (field, overrides) => {
    const attempt = () => checkQuoteEcho(request, quote(overrides));

    expect(attempt).toThrow(QuoteMismatchError);
    expect(attempt).toThrow(field);
    expect(attempt).not.toThrow(/120000|1\.7000|2\.5000/);
  });

  it('refuses a schedule whose regular instalments are not all equal, naming the field and no figure', () => {
    const uneven = schedule(36);
    uneven[10] = line(11, '5253.34');
    const attempt = () => checkQuoteEcho(request, quote({ schedule: uneven }));

    expect(attempt).toThrow(QuoteMismatchError);
    expect(attempt).toThrow('regularInstalments');
    expect(attempt).not.toThrow(/5253/);
  });

  it('lets the final instalment differ from the regular ones', () => {
    expect(() => checkQuoteEcho(request, quote({ schedule: schedule(36) }))).not.toThrow();
  });

  it('refuses a quote whose instalments do not add up to its total of payments, naming the field and no figure', () => {
    const attempt = () => checkQuoteEcho(request, quote({ totalOfPayments: '189120.01' }));

    expect(attempt).toThrow(QuoteMismatchError);
    expect(attempt).toThrow('totalOfPayments');
    expect(attempt).not.toThrow(/189120/);
  });

  it('compares the total by value, so "189120" equals "189120.00"', () => {
    expect(() => checkQuoteEcho(request, quote({ totalOfPayments: '189120' }))).not.toThrow();
  });

  it('names every field that differs', () => {
    expect(() => checkQuoteEcho(request, quote({ principal: '1.00', tenorMonths: 12, schedule: schedule(12) }))).toThrow(
      'principal, tenorMonths, schedule',
    );
  });
});

describe('readInstalments (ADR-004 R1: read from the schedule, never computed)', () => {
  it('reads the regular instalment from line 1, the final one from line n and the count from the lines', () => {
    const { regularInstalment, finalInstalment, instalmentCount } = readInstalments(schedule(36));

    expect(regularInstalment.toFixed(2)).toBe('5253.33');
    expect(finalInstalment.toFixed(2)).toBe('5253.45');
    expect(instalmentCount).toBe(36);
  });

  it('reads one line as both the regular and the final instalment', () => {
    const { regularInstalment, finalInstalment } = readInstalments([line(1, '100.00')]);

    expect(regularInstalment.equals(finalInstalment)).toBe(true);
  });

  it('refuses an empty schedule', () => {
    expect(() => readInstalments([])).toThrow(QuoteMismatchError);
  });
});

describe('offerFromQuote', () => {
  const context = { tenantId: 't-1', applicationId: 'a-1', preparedBy: 'u-1' } as const;

  it('stores the terms, and every figure, date and schedule line as the quote returned them', () => {
    const returned = quote();

    const offer = offerFromQuote(terms, returned, context);

    expect(offer).toMatchObject({
      ...context,
      basis: 'approved_terms',
      approvalDecisionId: 'd-1',
      tenorMonths: 36,
      grade: 'C',
      instalmentCount: 36,
      valueDate: '2026-11-28',
      maturityDate: '2029-11-28',
      quoteProvider: 'Simulated core banking',
      quoteReference: 'SIM-QT-0123456789abcdef',
    });
    expect([offer.interest, offer.totalOfPayments, offer.processingFee].map((value) => value.toFixed(2))).toEqual([
      '69120.00',
      '189120.00',
      '2400.00',
    ]);
    expect([offer.regularInstalment, offer.finalInstalment].map((value) => value.toFixed(2))).toEqual(['5253.33', '5253.45']);
    expect(offer.schedule).toEqual(returned.schedule);
    expect(offer.schedule).toHaveLength(36);
  });

  it('keeps the terms\' own rates, which the database checks against the pinned product', () => {
    const offer = offerFromQuote(terms, quote({ monthlyAddOnRatePercent: '1.6' }), context);

    expect([offer.monthlyAddOnRate, offer.processingFeeRate].map((value) => value.toFixed(4))).toEqual(['1.6000', '2.0000']);
  });

  it('keeps the recommended-terms basis with no approval decision', () => {
    const offer = offerFromQuote({ ...terms, basis: 'recommended_terms', approvalDecisionId: null }, quote(), context);

    expect(offer).toMatchObject({ basis: 'recommended_terms', approvalDecisionId: null });
  });
});
