import {
  type CreditBureauReport,
  type KycAmlResult,
  type PortCallOptions,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { SimulatedCreditBureauAdapter, SimulatedKycAmlAdapter, SimulatedServiceFaults } from './index';

// Seeded applicants by name, with the customer reference the seed gives them.
const REF = {
  'Maria Santos': 'SYN-0001',
  'Joel Reyes': 'SYN-0002',
  'Ramon Cruz': 'SYN-0003',
  'Liza Navarro': 'SYN-0004',
  'Nico Villareal': 'SYN-0005',
  'Rafael Gomez': 'SYN-0006',
} as const;

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const NO_OPTIONS: PortCallOptions = {};

function request(customerRef: string) {
  return { tenantId: TENANT_ID, applicantId: '00000000-0000-4000-8000-0000000000a1', customerRef };
}

function setUp() {
  const faults = new SimulatedServiceFaults();
  return {
    faults,
    bureau: new SimulatedCreditBureauAdapter(faults, { now: () => new Date('2026-11-28T03:00:00.000Z') }),
    kyc: new SimulatedKycAmlAdapter(faults, { now: () => new Date('2026-11-28T03:00:00.000Z') }),
  };
}

/** True once the promise has settled either way, after the microtask queue has drained. */
async function settlesWithin(promise: Promise<unknown>): Promise<boolean> {
  let settled = false;
  promise.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  for (let turn = 0; turn < 10; turn += 1) {
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
  return settled;
}

describe('simulated credit bureau (simulated-services spec)', () => {
  const table: ReadonlyArray<
    readonly [name: keyof typeof REF, depth: string, lines: number, years: number, obligations: string]
  > = [
    ['Maria Santos', 'full', 6, 7, '12000.00'],
    ['Joel Reyes', 'thin', 1, 0, '12000.00'],
    ['Ramon Cruz', 'full', 4, 9, '18000.00'],
    ['Liza Navarro', 'full', 5, 6, '10000.00'],
    ['Nico Villareal', 'full', 8, 10, '21500.00'],
    ['Rafael Gomez', 'full', 7, 12, '15000.00'],
  ];

  describe('Reports for the seeded applicants', () => {
    it.each(table)('returns the fixed report for %s', async (name, depth, lines, years, obligations) => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request(REF[name]), NO_OPTIONS);

      expect(report).toMatchObject({
        fileDepth: depth,
        tradeLines: lines,
        creditHistoryYears: years,
        existingDefault: false,
        recentMissedPayment: false,
        monthlyObligations: obligations,
      });
    });

    it.each(table)('labels the report for %s as simulated with a provider name', async (name) => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request(REF[name]), NO_OPTIONS);

      expect(report.simulated).toBe(true);
      expect(report.provider.trim()).not.toBe('');
    });

    it('carries monthly obligations as a string with two decimals, never a number', async () => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request(REF['Nico Villareal']), NO_OPTIONS);

      expect(typeof report.monthlyObligations).toBe('string');
      expect(report.monthlyObligations).toMatch(/^\d+\.\d{2}$/);
    });

    it('stamps producedAt as an ISO 8601 instant', async () => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request(REF['Maria Santos']), NO_OPTIONS);

      expect(new Date(report.producedAt).toISOString()).toBe(report.producedAt);
    });
  });

  describe('Same answer every time', () => {
    function withoutProducedAt(report: CreditBureauReport): Omit<CreditBureauReport, 'producedAt'> {
      const { producedAt, ...rest } = report;
      expect(typeof producedAt).toBe('string');
      return rest;
    }

    it('returns identical reports for Joel Reyes apart from producedAt', async () => {
      const { bureau } = setUp();

      const first = await bureau.getReport(request(REF['Joel Reyes']), NO_OPTIONS);
      const second = await bureau.getReport(request(REF['Joel Reyes']), NO_OPTIONS);

      expect(withoutProducedAt(second)).toEqual(withoutProducedAt(first));
    });

    it('returns the same report from a second adapter instance', async () => {
      const first = await setUp().bureau.getReport(request(REF['Joel Reyes']), NO_OPTIONS);
      const second = await setUp().bureau.getReport(request(REF['Joel Reyes']), NO_OPTIONS);

      expect(withoutProducedAt(second)).toEqual(withoutProducedAt(first));
    });

    it('does not let a caller change the fixture by mutating a returned report', async () => {
      const { bureau } = setUp();
      const first = await bureau.getReport(request(REF['Joel Reyes']), NO_OPTIONS);
      try {
        (first as { tradeLines: number }).tradeLines = 99;
      } catch {
        // a frozen result is fine too
      }

      const second = await bureau.getReport(request(REF['Joel Reyes']), NO_OPTIONS);

      expect(second.tradeLines).toBe(1);
    });
  });

  describe('Applicant without a report', () => {
    it('returns file depth none, zero trade lines and obligations 0.00 for an unknown reference', async () => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request('SYN-9999'), NO_OPTIONS);

      expect(report).toMatchObject({ fileDepth: 'none', tradeLines: 0, monthlyObligations: '0.00' });
    });

    it('labels the no-file report as simulated', async () => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request('SYN-9999'), NO_OPTIONS);

      expect(report.simulated).toBe(true);
    });

    it('reports no default and no missed payment for an applicant without a file', async () => {
      const { bureau } = setUp();

      const report = await bureau.getReport(request('SYN-9999'), NO_OPTIONS);

      expect(report).toMatchObject({ existingDefault: false, recentMissedPayment: false, creditHistoryYears: 0 });
    });

    it.each(['', 'syn-0001', 'SYN-0007', 'constructor', '__proto__', 'toString'])(
      'treats the reference %j as having no report',
      async (customerRef) => {
        const { bureau } = setUp();

        const report = await bureau.getReport(request(customerRef), NO_OPTIONS);

        expect(report).toMatchObject({ fileDepth: 'none', tradeLines: 0, monthlyObligations: '0.00' });
      },
    );
  });

  describe('fault modes', () => {
    it('rejects at once with ServiceUnavailableError cause outage', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'outage');

      const call = bureau.getReport(request(REF['Maria Santos']), NO_OPTIONS);

      await expect(call).rejects.toBeInstanceOf(ServiceUnavailableError);
      await expect(call).rejects.toMatchObject({ service: 'credit_bureau', cause: 'outage' });
    });

    it('fails an outage without waiting for any signal to abort', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'outage');
      const controller = new AbortController();

      const call = bureau.getReport(request(REF['Maria Santos']), { signal: controller.signal });
      call.catch(() => undefined);

      expect(await settlesWithin(call)).toBe(true);
    });

    it('does not resolve in timeout mode before the signal aborts', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'timeout');
      const controller = new AbortController();

      const call = bureau.getReport(request(REF['Maria Santos']), { signal: controller.signal });

      expect(await settlesWithin(call)).toBe(false);
      controller.abort(new Error('deadline'));
      await expect(call).rejects.toBeInstanceOf(Error);
    });

    it('rejects in timeout mode once the signal aborts and never returns a report', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'timeout');
      const controller = new AbortController();
      const call = bureau.getReport(request(REF['Maria Santos']), { signal: controller.signal });

      controller.abort(new Error('deadline'));

      await expect(call).rejects.toThrow();
    });

    it('rejects in timeout mode when the signal was already aborted before the call', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'timeout');
      const controller = new AbortController();
      controller.abort(new Error('deadline'));

      await expect(bureau.getReport(request(REF['Maria Santos']), { signal: controller.signal })).rejects.toThrow();
    });

    it('is abandoned by a caller deadline of a few milliseconds in timeout mode', async () => {
      jest.useFakeTimers();
      try {
        const { bureau, faults } = setUp();
        faults.setMode('credit_bureau', 'timeout');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(new Error('deadline')), 2000);
        const call = bureau.getReport(request(REF['Maria Santos']), { signal: controller.signal });
        const outcome = call.then(
          () => 'answered',
          () => 'rejected',
        );

        await jest.advanceTimersByTimeAsync(1999);
        const early = await Promise.race([outcome, Promise.resolve('pending')]);
        await jest.advanceTimersByTimeAsync(1);

        expect(early).toBe('pending');
        await expect(outcome).resolves.toBe('rejected');
        clearTimeout(timer);
      } finally {
        jest.useRealTimers();
      }
    });

    it('answers normally again after the mode is switched back to normal', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'outage');
      await expect(bureau.getReport(request(REF['Maria Santos']), NO_OPTIONS)).rejects.toBeInstanceOf(
        ServiceUnavailableError,
      );

      faults.setMode('credit_bureau', 'normal');

      await expect(bureau.getReport(request(REF['Maria Santos']), NO_OPTIONS)).resolves.toMatchObject({
        fileDepth: 'full',
      });
    });

    it('is not affected by the KYC/AML service being in outage', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('kyc_aml', 'outage');

      await expect(bureau.getReport(request(REF['Maria Santos']), NO_OPTIONS)).resolves.toMatchObject({
        fileDepth: 'full',
      });
    });

    it('outage applies to an unknown applicant too', async () => {
      const { bureau, faults } = setUp();
      faults.setMode('credit_bureau', 'outage');

      await expect(bureau.getReport(request('SYN-9999'), NO_OPTIONS)).rejects.toMatchObject({ cause: 'outage' });
    });
  });
});

describe('simulated KYC/AML (simulated-services spec)', () => {
  describe('Ramon Cruz matches the simulated sanctions list', () => {
    it('returns identity verified and a match on "Simulated sanctions list"', async () => {
      const { kyc } = setUp();

      const result = await kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS);

      expect(result.identityVerified).toBe(true);
      expect(result.sanctionsMatch?.list).toBe('Simulated sanctions list');
    });

    it('names a synthetic entry that is not the applicant name', async () => {
      const { kyc } = setUp();

      const result = await kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS);

      expect(result.sanctionsMatch?.entryName.trim()).toBeTruthy();
      expect(result.sanctionsMatch?.entryName.toLowerCase()).toContain('simulated');
      expect(result.sanctionsMatch?.entryName).not.toContain('Ramon');
      expect(result.sanctionsMatch?.entryName).not.toContain('Cruz');
    });

    it('labels the match result as simulated with a provider name', async () => {
      const { kyc } = setUp();

      const result = await kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS);

      expect(result.simulated).toBe(true);
      expect(result.provider.trim()).not.toBe('');
    });

    it('returns the same match every time', async () => {
      const { kyc } = setUp();

      const first = await kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS);
      const second = await kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS);

      expect(second.sanctionsMatch).toEqual(first.sanctionsMatch);
    });
  });

  describe('Other seeded applicants are clear', () => {
    it.each(['Maria Santos', 'Joel Reyes', 'Liza Navarro', 'Nico Villareal', 'Rafael Gomez'] as const)(
      'returns identity verified and no sanctions match for %s',
      async (name) => {
        const { kyc } = setUp();

        const result: KycAmlResult = await kyc.screen(request(REF[name]), NO_OPTIONS);

        expect(result.identityVerified).toBe(true);
        expect(result.sanctionsMatch).toBeNull();
        expect(result.simulated).toBe(true);
      },
    );
  });

  describe('Applicant it has no fixture for', () => {
    it.each(['SYN-9999', 'constructor', '__proto__', 'toString'])(
      'still returns a complete labelled result for the reference %j',
      async (customerRef) => {
        const { kyc } = setUp();

        const result = await kyc.screen(request(customerRef), NO_OPTIONS);

        expect(result.simulated).toBe(true);
        expect(typeof result.identityVerified).toBe('boolean');
        expect(result.sanctionsMatch === null || typeof result.sanctionsMatch.list === 'string').toBe(true);
      },
    );
  });

  describe('fault modes', () => {
    it('rejects at once with ServiceUnavailableError cause outage', async () => {
      const { kyc, faults } = setUp();
      faults.setMode('kyc_aml', 'outage');

      const call = kyc.screen(request(REF['Maria Santos']), NO_OPTIONS);

      await expect(call).rejects.toBeInstanceOf(ServiceUnavailableError);
      await expect(call).rejects.toMatchObject({ service: 'kyc_aml', cause: 'outage' });
    });

    it('does not resolve in timeout mode before the signal aborts', async () => {
      const { kyc, faults } = setUp();
      faults.setMode('kyc_aml', 'timeout');
      const controller = new AbortController();

      const call = kyc.screen(request(REF['Maria Santos']), { signal: controller.signal });

      expect(await settlesWithin(call)).toBe(false);
      controller.abort(new Error('deadline'));
      await expect(call).rejects.toBeInstanceOf(Error);
    });

    it('rejects in timeout mode when the signal was already aborted before the call', async () => {
      const { kyc, faults } = setUp();
      faults.setMode('kyc_aml', 'timeout');
      const controller = new AbortController();
      controller.abort(new Error('deadline'));

      await expect(kyc.screen(request(REF['Maria Santos']), { signal: controller.signal })).rejects.toThrow();
    });

    it('is not affected by the credit bureau being in timeout', async () => {
      const { kyc, faults } = setUp();
      faults.setMode('credit_bureau', 'timeout');

      await expect(kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS)).resolves.toMatchObject({
        identityVerified: true,
      });
    });

    it('is not affected by the credit bureau being in outage', async () => {
      const { kyc, faults } = setUp();
      faults.setMode('credit_bureau', 'outage');

      await expect(kyc.screen(request(REF['Ramon Cruz']), NO_OPTIONS)).resolves.toMatchObject({
        sanctionsMatch: { list: 'Simulated sanctions list' },
      });
    });
  });
});

describe('SimulatedServiceFaults (Default mode)', () => {
  it('defaults both services to normal', () => {
    const faults = new SimulatedServiceFaults();

    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(faults.getMode('kyc_aml')).toBe('normal');
  });

  it('starts each service in the mode it was seeded with', () => {
    const faults = new SimulatedServiceFaults({ credit_bureau: 'outage', kyc_aml: 'timeout' });

    expect(faults.getMode('credit_bureau')).toBe('outage');
    expect(faults.getMode('kyc_aml')).toBe('timeout');
  });

  it('changes one service without changing the other', () => {
    const faults = new SimulatedServiceFaults();

    faults.setMode('kyc_aml', 'outage');

    expect(faults.getMode('credit_bureau')).toBe('normal');
    expect(faults.getMode('kyc_aml')).toBe('outage');
  });

  it('does not change its modes when the seed object is changed afterwards', () => {
    const seed = { credit_bureau: 'normal', kyc_aml: 'normal' } as { credit_bureau: 'normal' | 'outage'; kyc_aml: 'normal' };
    const faults = new SimulatedServiceFaults(seed);

    seed.credit_bureau = 'outage';

    expect(faults.getMode('credit_bureau')).toBe('normal');
  });
});
