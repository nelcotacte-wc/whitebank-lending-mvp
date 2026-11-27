import { CREDIT_BUREAU_PORT, KYC_AML_PORT, type CreditBureauPort, type KycAmlPort, ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import { Test } from '@nestjs/testing';
import { type Clock, ClockModule } from '@whitebank-lending-mvp/core';
import { SimulatedCreditBureauAdapter } from './credit-bureau/simulated-credit-bureau.adapter';
import { SimulatedKycAmlAdapter } from './kyc-aml/simulated-kyc-aml.adapter';
import { SimulatedServiceFaults } from './simulated-service-faults';
import { SimulatedServicesModule } from './simulated-services.module';

const ids = { tenantId: 'tenant-1', applicantId: 'applicant-1' };
const NOW = new Date('2026-11-28T03:00:00.000Z');
const clock: Clock = { now: () => NOW };

describe('simulated credit bureau (simulated-services spec)', () => {
  const faults = new SimulatedServiceFaults();
  const bureau = new SimulatedCreditBureauAdapter(faults, clock);

  it.each([
    ['SYN-0001', 'full', 6, 7, '12000.00'],
    ['SYN-0002', 'thin', 1, 0, '12000.00'],
    ['SYN-0003', 'full', 4, 9, '18000.00'],
    ['SYN-0004', 'full', 5, 6, '10000.00'],
    ['SYN-0005', 'full', 8, 10, '21500.00'],
    ['SYN-0006', 'full', 7, 12, '15000.00'],
  ])('Reports for the seeded applicants: %s', async (customerRef, fileDepth, tradeLines, creditHistoryYears, monthlyObligations) => {
    const report = await bureau.getReport({ ...ids, customerRef }, {});

    expect(report).toMatchObject({
      simulated: true,
      fileDepth,
      tradeLines,
      creditHistoryYears,
      existingDefault: false,
      recentMissedPayment: false,
      monthlyObligations,
    });
    expect(report.reference).toBe(`SIM-CB-000${customerRef.slice(-1)}`);
  });

  it('Same answer every time: identical apart from the time produced', async () => {
    const first = await bureau.getReport({ ...ids, customerRef: 'SYN-0002' }, {});
    const second = await bureau.getReport({ ...ids, customerRef: 'SYN-0002' }, {});

    expect({ ...first, producedAt: '' }).toEqual({ ...second, producedAt: '' });
  });

  it('stamps producedAt from the injected clock, not the system time', async () => {
    const report = await bureau.getReport({ ...ids, customerRef: 'SYN-0001' }, {});

    expect(report.producedAt).toBe(NOW.toISOString());
  });

  it('Applicant without a report: file depth none, no trade lines, obligations 0.00', async () => {
    const report = await bureau.getReport({ ...ids, customerRef: 'SYN-9999' }, {});

    expect(report).toMatchObject({ simulated: true, fileDepth: 'none', tradeLines: 0, monthlyObligations: '0.00' });
  });
});

describe('simulated KYC/AML (simulated-services spec)', () => {
  const faults = new SimulatedServiceFaults();
  const kyc = new SimulatedKycAmlAdapter(faults, clock);

  it('stamps producedAt from the injected clock, not the system time', async () => {
    const result = await kyc.screen({ ...ids, customerRef: 'SYN-0001' }, {});

    expect(result.producedAt).toBe(NOW.toISOString());
  });

  it('Ramon Cruz matches the simulated sanctions list', async () => {
    const result = await kyc.screen({ ...ids, customerRef: 'SYN-0003' }, {});

    expect(result).toMatchObject({
      simulated: true,
      identityVerified: true,
      sanctionsMatch: { list: 'Simulated sanctions list', entryName: 'SIMULATED WATCHLIST ENTRY 0003' },
    });
  });

  it.each(['SYN-0001', 'SYN-0002', 'SYN-0004', 'SYN-0005', 'SYN-0006'])('Other seeded applicants are clear: %s', async (customerRef) => {
    const result = await kyc.screen({ ...ids, customerRef }, {});

    expect(result).toMatchObject({ simulated: true, identityVerified: true, sanctionsMatch: null });
  });
});

describe('fault modes (simulated-services spec, design D6)', () => {
  it('answers normally by default', async () => {
    const faults = new SimulatedServiceFaults();

    await expect(new SimulatedCreditBureauAdapter(faults, clock).getReport({ ...ids, customerRef: 'SYN-0001' }, {})).resolves.toBeDefined();
    await expect(new SimulatedKycAmlAdapter(faults, clock).screen({ ...ids, customerRef: 'SYN-0001' }, {})).resolves.toBeDefined();
  });

  it('Bureau in outage: fails at once as unavailable, and KYC/AML is unaffected', async () => {
    const faults = new SimulatedServiceFaults({ credit_bureau: 'outage', kyc_aml: 'normal' });

    await expect(new SimulatedCreditBureauAdapter(faults, clock).getReport({ ...ids, customerRef: 'SYN-0001' }, {})).rejects.toMatchObject({
      name: 'ServiceUnavailableError',
      service: 'credit_bureau',
      cause: 'outage',
    });
    await expect(new SimulatedKycAmlAdapter(faults, clock).screen({ ...ids, customerRef: 'SYN-0001' }, {})).resolves.toBeDefined();
  });

  it('KYC/AML in outage throws ServiceUnavailableError', async () => {
    const faults = new SimulatedServiceFaults({ credit_bureau: 'normal', kyc_aml: 'outage' });

    await expect(new SimulatedKycAmlAdapter(faults, clock).screen({ ...ids, customerRef: 'SYN-0001' }, {})).rejects.toBeInstanceOf(ServiceUnavailableError);
  });

  it('Timeout: never resolves on its own, and rejects when the caller aborts', async () => {
    const faults = new SimulatedServiceFaults({ credit_bureau: 'timeout', kyc_aml: 'normal' });
    const bureau = new SimulatedCreditBureauAdapter(faults, clock);
    const controller = new AbortController();
    let settled = false;
    const call = bureau.getReport({ ...ids, customerRef: 'SYN-0001' }, { signal: controller.signal }).finally(() => {
      settled = true;
    });
    const outcome = call.catch((error: unknown) => error);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(settled).toBe(false);

    controller.abort(new Error('deadline'));
    await expect(outcome).resolves.toEqual(new Error('deadline'));
  });

  it('Timeout: an already aborted signal rejects at once', async () => {
    const faults = new SimulatedServiceFaults({ credit_bureau: 'normal', kyc_aml: 'timeout' });
    const signal = AbortSignal.abort();

    await expect(new SimulatedKycAmlAdapter(faults, clock).screen({ ...ids, customerRef: 'SYN-0001' }, { signal })).rejects.toBeDefined();
  });

  it('setMode changes a service at runtime, and only that service', () => {
    const faults = new SimulatedServiceFaults();

    faults.setMode('kyc_aml', 'timeout');

    expect(faults.getMode('kyc_aml')).toBe('timeout');
    expect(faults.getMode('credit_bureau')).toBe('normal');
  });

  it('the module provides the ports and one shared fault switch seeded from config', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ClockModule, SimulatedServicesModule.forRoot({ credit_bureau: 'outage', kyc_aml: 'normal' })],
    }).compile();
    const faults = moduleRef.get(SimulatedServiceFaults);
    const bureau = moduleRef.get<CreditBureauPort>(CREDIT_BUREAU_PORT);
    const kyc = moduleRef.get<KycAmlPort>(KYC_AML_PORT);

    await expect(bureau.getReport({ ...ids, customerRef: 'SYN-0001' }, {})).rejects.toBeInstanceOf(ServiceUnavailableError);

    faults.setMode('credit_bureau', 'normal');
    await expect(bureau.getReport({ ...ids, customerRef: 'SYN-0001' }, {})).resolves.toBeDefined();
    await expect(kyc.screen({ ...ids, customerRef: 'SYN-0001' }, {})).resolves.toBeDefined();
    await moduleRef.close();
  });
});
