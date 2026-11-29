import {
  type CreditBureauPort,
  type CreditBureauReport,
  type KycAmlPort,
  type KycAmlResult,
  ServiceUnavailableError,
} from '@whitebank-lending-mvp/contracts';
import { ServiceCaller } from './service-caller';

const request = { tenantId: 'tenant-1', applicantId: 'applicant-1', customerRef: 'SYN-0001' };
const TIMEOUT_MS = 200;
const NOW = '2026-11-28T03:00:00.000Z';
const clock = { now: () => new Date(NOW) };

const report: CreditBureauReport = {
  simulated: true,
  provider: 'Simulated Credit Bureau',
  reference: 'SIM-CB-0001',
  producedAt: '2026-01-01T00:00:00.000Z',
  fileDepth: 'full',
  tradeLines: 6,
  creditHistoryYears: 7,
  existingDefault: false,
  recentMissedPayment: false,
  monthlyObligations: '12000.00',
};
const screening: KycAmlResult = {
  simulated: true,
  provider: 'Simulated KYC/AML Service',
  reference: 'SIM-KYC-0001',
  producedAt: '2026-01-01T00:00:00.000Z',
  identityVerified: true,
  sanctionsMatch: null,
};

/** Waits on the abort signal and never answers on its own, like the simulated timeout mode. */
function neverAnswers(signal: AbortSignal | undefined): Promise<never> {
  return new Promise<never>((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

const answering: { bureau: CreditBureauPort; kyc: KycAmlPort } = {
  bureau: { getReport: () => Promise.resolve(report) },
  kyc: { screen: () => Promise.resolve(screening) },
};
/** A failed call as the record stores it: labelled simulated, with its provider and the failure time. */
const BUREAU_FAILED = { simulated: true, provider: 'Simulated Credit Bureau', at: NOW } as const;
const KYC_FAILED = { simulated: true, provider: 'Simulated KYC/AML Service', at: NOW } as const;
const outage = (service: 'credit_bureau' | 'kyc_aml'): Promise<never> => Promise.reject(new ServiceUnavailableError(service, 'outage'));
const caller = (bureau: CreditBureauPort, kyc: KycAmlPort): ServiceCaller => new ServiceCaller(bureau, kyc, TIMEOUT_MS, clock);

describe('ServiceCaller (simulated-services spec, design D6)', () => {
  it('returns both results as available when both services answer', async () => {
    const results = await caller(answering.bureau, answering.kyc).callBoth(request);

    expect(results).toEqual({
      creditBureau: { status: 'available', result: report },
      kycAml: { status: 'available', result: screening },
    });
  });

  it('passes the request and a deadline signal to each port', async () => {
    const getReport = jest.fn().mockResolvedValue(report);
    const screen = jest.fn().mockResolvedValue(screening);

    await caller({ getReport }, { screen }).callBoth(request);

    expect(getReport).toHaveBeenCalledWith(request, { signal: expect.any(AbortSignal) });
    expect(screen).toHaveBeenCalledWith(request, { signal: expect.any(AbortSignal) });
  });

  it('Bureau in outage: that call is unavailable with cause outage, the other is unaffected', async () => {
    const results = await caller({ getReport: () => outage('credit_bureau') }, answering.kyc).callBoth(request);

    expect(results.creditBureau).toEqual({ status: 'unavailable', cause: 'outage', ...BUREAU_FAILED });
    expect(results.kycAml).toEqual({ status: 'available', result: screening });
  });

  it('KYC/AML in timeout: abandoned after about one timeout, with cause timeout, the other is unaffected', async () => {
    const started = Date.now();

    const results = await caller(answering.bureau, { screen: (_r, o) => neverAnswers(o.signal) }).callBoth(request);
    const elapsed = Date.now() - started;

    expect(results.kycAml).toEqual({ status: 'unavailable', cause: 'timeout', ...KYC_FAILED });
    expect(results.creditBureau).toEqual({ status: 'available', result: report });
    expect(elapsed).toBeGreaterThanOrEqual(TIMEOUT_MS - 20);
    expect(elapsed).toBeLessThan(TIMEOUT_MS * 2);
  });

  it('holds the deadline for a port that ignores the abort signal', async () => {
    const slow = new Promise<CreditBureauReport>((resolve) => setTimeout(() => resolve(report), TIMEOUT_MS * 5).unref());

    const results = await caller({ getReport: () => slow }, answering.kyc).callBoth(request);

    expect(results.creditBureau).toEqual({ status: 'unavailable', cause: 'timeout', ...BUREAU_FAILED });
  });

  it('Both failing: outage and timeout together take about one timeout, not two', async () => {
    const started = Date.now();

    const results = await caller({ getReport: (_r, o) => neverAnswers(o.signal) }, { screen: () => outage('kyc_aml') }).callBoth(request);
    const elapsed = Date.now() - started;

    expect(results).toEqual({
      creditBureau: { status: 'unavailable', cause: 'timeout', ...BUREAU_FAILED },
      kycAml: { status: 'unavailable', cause: 'outage', ...KYC_FAILED },
    });
    expect(elapsed).toBeLessThan(TIMEOUT_MS * 2);
  });

  it('Both timing out: the worst case is about one timeout', async () => {
    const started = Date.now();

    const results = await caller(
      { getReport: (_r, o) => neverAnswers(o.signal) },
      { screen: (_r, o) => neverAnswers(o.signal) },
    ).callBoth(request);
    const elapsed = Date.now() - started;

    expect(results.creditBureau).toEqual({ status: 'unavailable', cause: 'timeout', ...BUREAU_FAILED });
    expect(results.kycAml).toEqual({ status: 'unavailable', cause: 'timeout', ...KYC_FAILED });
    expect(elapsed).toBeGreaterThanOrEqual(TIMEOUT_MS - 20);
    expect(elapsed).toBeLessThan(TIMEOUT_MS * 2);
  });

  it('Both in outage: unavailable at once, without waiting for the deadline', async () => {
    const started = Date.now();

    const results = await caller({ getReport: () => outage('credit_bureau') }, { screen: () => outage('kyc_aml') }).callBoth(request);

    expect(results.creditBureau).toEqual({ status: 'unavailable', cause: 'outage', ...BUREAU_FAILED });
    expect(results.kycAml).toEqual({ status: 'unavailable', cause: 'outage', ...KYC_FAILED });
    expect(Date.now() - started).toBeLessThan(TIMEOUT_MS / 2);
  });

  it('does not hide an unexpected error as an outage', async () => {
    const broken = { getReport: () => Promise.reject(new Error('bug in the adapter')) };

    await expect(caller(broken, answering.kyc).callBoth(request)).rejects.toThrow('bug in the adapter');
  });
});

describe('ServiceCaller.callOne (decision-recheck: only the named service is called)', () => {
  it('Bureau answers: returns its result and does not call KYC/AML', async () => {
    const getReport = jest.fn().mockResolvedValue(report);
    const screen = jest.fn().mockResolvedValue(screening);

    const outcome = await caller({ getReport }, { screen }).callOne('credit_bureau', request);

    expect(outcome).toEqual({ status: 'available', result: report });
    expect(getReport).toHaveBeenCalledWith(request, { signal: expect.any(AbortSignal) });
    expect(screen).not.toHaveBeenCalled();
  });

  it('KYC/AML answers: returns its result and does not call the bureau', async () => {
    const getReport = jest.fn().mockResolvedValue(report);
    const screen = jest.fn().mockResolvedValue(screening);

    const outcome = await caller({ getReport }, { screen }).callOne('kyc_aml', request);

    expect(outcome).toEqual({ status: 'available', result: screening });
    expect(screen).toHaveBeenCalledWith(request, { signal: expect.any(AbortSignal) });
    expect(getReport).not.toHaveBeenCalled();
  });

  it('Bureau in outage: unavailable with cause outage, labelled simulated, at once', async () => {
    const started = Date.now();

    const outcome = await caller({ getReport: () => outage('credit_bureau') }, answering.kyc).callOne('credit_bureau', request);

    expect(outcome).toEqual({ status: 'unavailable', cause: 'outage', ...BUREAU_FAILED });
    expect(Date.now() - started).toBeLessThan(TIMEOUT_MS / 2);
  });

  it('KYC/AML in outage: unavailable with cause outage, labelled simulated', async () => {
    const outcome = await caller(answering.bureau, { screen: () => outage('kyc_aml') }).callOne('kyc_aml', request);

    expect(outcome).toEqual({ status: 'unavailable', cause: 'outage', ...KYC_FAILED });
  });

  it('Bureau timing out: abandoned after about one timeout, with cause timeout', async () => {
    const started = Date.now();

    const outcome = await caller({ getReport: (_r, o) => neverAnswers(o.signal) }, answering.kyc).callOne('credit_bureau', request);
    const elapsed = Date.now() - started;

    expect(outcome).toEqual({ status: 'unavailable', cause: 'timeout', ...BUREAU_FAILED });
    expect(elapsed).toBeGreaterThanOrEqual(TIMEOUT_MS - 20);
    expect(elapsed).toBeLessThan(TIMEOUT_MS * 2);
  });

  it('KYC/AML timing out: abandoned after about one timeout, with cause timeout', async () => {
    const started = Date.now();

    const outcome = await caller(answering.bureau, { screen: (_r, o) => neverAnswers(o.signal) }).callOne('kyc_aml', request);
    const elapsed = Date.now() - started;

    expect(outcome).toEqual({ status: 'unavailable', cause: 'timeout', ...KYC_FAILED });
    expect(elapsed).toBeGreaterThanOrEqual(TIMEOUT_MS - 20);
    expect(elapsed).toBeLessThan(TIMEOUT_MS * 2);
  });

  it('holds the deadline for a port that ignores the abort signal', async () => {
    const slow = new Promise<KycAmlResult>((resolve) => setTimeout(() => resolve(screening), TIMEOUT_MS * 5).unref());

    const outcome = await caller(answering.bureau, { screen: () => slow }).callOne('kyc_aml', request);

    expect(outcome).toEqual({ status: 'unavailable', cause: 'timeout', ...KYC_FAILED });
  });

  it('does not hide an unexpected error as an outage', async () => {
    const broken = { screen: () => Promise.reject(new Error('bug in the adapter')) };

    await expect(caller(answering.bureau, broken).callOne('kyc_aml', request)).rejects.toThrow('bug in the adapter');
  });
});
