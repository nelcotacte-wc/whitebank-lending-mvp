import { type LoanQuote, type ScheduleLine, ServiceRejectedError, ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  OfferNotAvailableError,
  type Principal,
  Role,
  RoleNotAllowedError,
  SimulatedServiceUnavailableError,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { QuoteMismatchError } from './offer-quote';
import { type NewOffer, OFFER_APPLICATION_CONSTRAINT } from './offers.repository';
import { OfferService } from './offer.service';

const APPLICATION_ID = 'a1000000-0000-4000-8000-000000000401';
const paolo: Principal = { userId: 'u-1', tenantId: 't-1', displayName: 'Paolo Tan', role: Role.LoanOfficer, console: 'backoffice' };
const rina: Principal = { ...paolo, userId: 'u-2', displayName: 'Rina Aquino', role: Role.Approver };

function schedule(count: number): ScheduleLine[] {
  return Array.from({ length: count }, (_unused, index) => ({
    instalmentNumber: index + 1,
    dueDate: '2026-12-28',
    instalment: '8050.00',
    principalPart: '6250.00',
    interestPart: '1800.00',
  }));
}

/** F1: 150000.00 over 24 months at 1.2 percent a month, as the core would answer. */
function quote(overrides: Partial<LoanQuote> = {}): LoanQuote {
  return {
    simulated: true,
    provider: 'Simulated core banking',
    reference: 'SIM-QT-0123456789abcdef',
    principal: '150000.00',
    tenorMonths: 24,
    monthlyAddOnRatePercent: '1.2000',
    processingFeeRatePercent: '2.0000',
    interest: '43200.00',
    totalOfPayments: '193200.00',
    processingFee: '3000.00',
    valueDate: '2026-11-28',
    maturityDate: '2028-11-28',
    schedule: schedule(24),
    ...overrides,
  };
}

function uniqueViolation(constraint: string): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate'), { code: '23505', constraint }));
}

interface Setup {
  readonly service: OfferService;
  readonly core: { quote: jest.Mock };
  readonly offers: { findByApplicationId: jest.Mock; insertOffer: jest.Mock };
}

function setup(
  options: {
    status?: ApplicationStatus;
    existingOffer?: object | null;
    recommendedAmount?: string | null;
    quoteImpl?: jest.Mock;
    insertImpl?: jest.Mock;
    timeoutMs?: number;
  } = {},
): Setup {
  const status = options.status ?? ApplicationStatus.AutoApproved;
  const application = { id: APPLICATION_ID, tenantId: 't-1', status, loanProductId: 'p-1' };
  const recommendedAmount = options.recommendedAmount === undefined ? '150000.00' : options.recommendedAmount;
  const record = { grade: 'A', evaluation: { recommendedTerms: { amount: recommendedAmount, tenorMonths: 24, note: null } } };
  const core = { quote: options.quoteImpl ?? jest.fn().mockResolvedValue(quote()) };
  const offers = {
    findByApplicationId: jest.fn().mockResolvedValue(options.existingOffer ?? null),
    insertOffer: options.insertImpl ?? jest.fn().mockResolvedValue({ id: 'o-1' }),
  };
  const dataSource = { transaction: jest.fn((work: (manager: unknown) => unknown) => work({})) };
  const service = new OfferService(
    dataSource as never,
    { findByIdInTenant: jest.fn().mockResolvedValue(application) } as never,
    { findCurrentByApplicationId: jest.fn().mockResolvedValue(record) } as never,
    { getById: jest.fn().mockResolvedValue({ processingFeeRate: toDecimal('2.0000') }) } as never,
    { listForApplication: jest.fn().mockResolvedValue([]) } as never,
    offers as never,
    { findOneByOrFail: jest.fn().mockResolvedValue({ monthlyAddOnRate: toDecimal('1.2000') }) } as never,
    core as never,
    options.timeoutMs ?? 100,
  );
  return { service, core, offers };
}

describe('OfferService.prepare (loan-offer spec)', () => {
  it('asks the core to quote the terms and the grade\'s rates, and stores what it returns (F1)', async () => {
    const { service, core, offers } = setup();

    await expect(service.prepare(paolo, APPLICATION_ID)).resolves.toEqual({ applicationId: APPLICATION_ID, created: true });

    expect(core.quote).toHaveBeenCalledWith(
      { principal: '150000.00', tenorMonths: 24, monthlyAddOnRatePercent: '1.2000', processingFeeRatePercent: '2.0000' },
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    const stored = (offers.insertOffer.mock.calls[0] as [unknown, NewOffer])[1];
    expect(stored).toMatchObject({
      tenantId: 't-1',
      applicationId: APPLICATION_ID,
      basis: 'recommended_terms',
      preparedBy: 'u-1',
      quoteReference: 'SIM-QT-0123456789abcdef',
      instalmentCount: 24,
    });
    expect(stored.interest.toFixed(2)).toBe('43200.00');
    expect(stored.regularInstalment.toFixed(2)).toBe('8050.00');
  });

  it('returns the stored offer without asking the core again when the case already has one', async () => {
    const { service, core, offers } = setup({ existingOffer: { id: 'o-1' } });

    await expect(service.prepare(paolo, APPLICATION_ID)).resolves.toEqual({ applicationId: APPLICATION_ID, created: false });

    expect(core.quote).not.toHaveBeenCalled();
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('refuses a case outside the caller\'s view with ROLE_NOT_ALLOWED before asking the core', async () => {
    const { service, core } = setup({ status: ApplicationStatus.Referred });

    await expect(service.prepare(rina, APPLICATION_ID)).rejects.toBeInstanceOf(RoleNotAllowedError);
    expect(core.quote).not.toHaveBeenCalled();
  });

  it('refuses a referred case with OFFER_NOT_AVAILABLE and the spec\'s detail, storing nothing', async () => {
    const { service, core, offers } = setup({ status: ApplicationStatus.Referred });

    const attempt = service.prepare(paolo, APPLICATION_ID);

    await expect(attempt).rejects.toBeInstanceOf(OfferNotAvailableError);
    await expect(attempt).rejects.toThrow('An offer can be prepared only for an approved or auto-approved case.');
    expect(core.quote).not.toHaveBeenCalled();
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('refuses an auto-approved case with no recommended amount, storing nothing', async () => {
    const { service, core, offers } = setup({ recommendedAmount: null });

    await expect(service.prepare(paolo, APPLICATION_ID)).rejects.toBeInstanceOf(OfferNotAvailableError);
    expect(core.quote).not.toHaveBeenCalled();
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('answers a core outage with the spec\'s 503 detail and stores nothing', async () => {
    const { service, offers } = setup({ quoteImpl: jest.fn().mockRejectedValue(new ServiceUnavailableError('core_banking', 'outage')) });

    const attempt = service.prepare(paolo, APPLICATION_ID);

    await expect(attempt).rejects.toBeInstanceOf(SimulatedServiceUnavailableError);
    await expect(attempt).rejects.toThrow('Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.');
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('answers a core that does not answer in time with cause "timeout" and stores nothing', async () => {
    const { service, offers } = setup({ quoteImpl: jest.fn(() => new Promise<never>(() => undefined)), timeoutMs: 50 });

    await expect(service.prepare(paolo, APPLICATION_ID)).rejects.toThrow(
      'Core banking (simulated) is unavailable (timeout). No offer was prepared. Try again shortly.',
    );
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('stores nothing and fails with a 500-class error when the quote does not echo the terms', async () => {
    const { service, offers } = setup({ quoteImpl: jest.fn().mockResolvedValue(quote({ principal: '140000.00' })) });

    await expect(service.prepare(paolo, APPLICATION_ID)).rejects.toBeInstanceOf(QuoteMismatchError);
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('stores nothing and does not turn a rejection by the core into an outage', async () => {
    const rejected = new ServiceRejectedError('core_banking', 'INVALID_REQUEST', { fields: ['principal'] });
    const { service, offers } = setup({ quoteImpl: jest.fn().mockRejectedValue(rejected) });

    await expect(service.prepare(paolo, APPLICATION_ID)).rejects.toBe(rejected);
    expect(offers.insertOffer).not.toHaveBeenCalled();
  });

  it('answers with the existing offer when a concurrent prepare stored one first', async () => {
    const { service } = setup({ insertImpl: jest.fn().mockRejectedValue(uniqueViolation(OFFER_APPLICATION_CONSTRAINT)) });

    await expect(service.prepare(paolo, APPLICATION_ID)).resolves.toEqual({ applicationId: APPLICATION_ID, created: false });
  });

  it('rethrows any other insert failure', async () => {
    const failure = new Error('database down');
    const { service } = setup({ insertImpl: jest.fn().mockRejectedValue(failure) });

    await expect(service.prepare(paolo, APPLICATION_ID)).rejects.toBe(failure);
  });
});
