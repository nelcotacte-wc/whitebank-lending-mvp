import { ServiceUnavailableError } from '@whitebank-lending-mvp/contracts';
import {
  ApplicationStatus,
  ConcurrentUpdateError,
  IdempotencyKeyReusedError,
  InvalidStatusTransitionError,
  OfferNotAvailableError,
  type Principal,
  Role,
  RoleNotAllowedError,
  SimulatedServiceUnavailableError,
  toDecimal,
} from '@whitebank-lending-mvp/core';
import { QueryFailedError } from 'typeorm';
import { offerAcceptanceFingerprint, offerDocumentFingerprint } from './offer-acceptance-fingerprint';
import { OFFER_ACCEPTANCE_APPLICATION_CONSTRAINT, OFFER_ACCEPTANCE_KEY_CONSTRAINT } from './offer-acceptances.repository';
import { OfferAcceptanceService } from './offer-acceptance.service';

const APPLICATION_ID = 'a1000000-0000-4000-8000-000000000401';
const KEY = 'b1000000-0000-4000-8000-000000000001';
const request = { version: 3, borrowerAccepted: true } as const;
const paolo: Principal = { userId: 'u-1', tenantId: 't-1', displayName: 'Paolo Tan', role: Role.LoanOfficer, console: 'backoffice' };
const marco: Principal = { ...paolo, userId: 'u-3', displayName: 'Marco Bautista', role: Role.LoanOperations };

const offer = {
  id: 'o-1',
  amount: toDecimal('150000.00'),
  tenorMonths: 24,
  monthlyAddOnRate: toDecimal('1.2000'),
  processingFeeRate: toDecimal('2.0000'),
  interest: toDecimal('43200.00'),
  totalOfPayments: toDecimal('193200.00'),
  processingFee: toDecimal('3000.00'),
  regularInstalment: toDecimal('8050.00'),
  finalInstalment: toDecimal('8050.00'),
  instalmentCount: 24,
  quoteReference: 'SIM-QT-0123456789abcdef',
};

const signature = { simulated: true, provider: 'Simulated e-signature', signatureReference: 'SIM-ES-0A1B2C3D4E5F', signedAt: '2026-11-28T03:00:00.000Z' };

function uniqueViolation(constraint: string): QueryFailedError {
  return new QueryFailedError('INSERT', [], Object.assign(new Error('duplicate'), { code: '23505', constraint }));
}

function setup(
  options: {
    status?: ApplicationStatus;
    version?: number;
    offer?: object | null;
    storedByKey?: object | null;
    signImpl?: jest.Mock;
    moveImpl?: jest.Mock;
    recordImpl?: jest.Mock;
    timeoutMs?: number;
  } = {},
) {
  const application = {
    id: APPLICATION_ID,
    tenantId: 't-1',
    applicantId: 'p-1',
    status: options.status ?? ApplicationStatus.AutoApproved,
    version: options.version ?? 3,
  };
  const eSignature = { sign: options.signImpl ?? jest.fn().mockResolvedValue(signature) };
  const lifecycle = { move: options.moveImpl ?? jest.fn().mockResolvedValue({ version: 4, sequence: 3 }) };
  const acceptances = {
    findByIdempotencyKey: jest.fn().mockResolvedValue(options.storedByKey ?? null),
    record: options.recordImpl ?? jest.fn().mockResolvedValue({ id: 'x-1', signatureReference: signature.signatureReference, signatureProvider: signature.provider }),
  };
  const dataSource = { transaction: jest.fn((work: (manager: unknown) => unknown) => work({ tx: true })) };
  const service = new OfferAcceptanceService(
    dataSource as never,
    { findByIdInTenant: jest.fn().mockResolvedValue(application) } as never,
    lifecycle as never,
    { findByApplicationId: jest.fn().mockResolvedValue(options.offer === undefined ? offer : options.offer) } as never,
    acceptances as never,
    { findOneByOrFail: jest.fn().mockResolvedValue({ customerRef: 'SYN-0001' }) } as never,
    eSignature,
    options.timeoutMs ?? 100,
  );
  return { service, eSignature, lifecycle, acceptances, dataSource };
}

describe('OfferAcceptanceService.accept (loan-offer spec)', () => {
  it('signs with the acceptance key, then stores the acceptance and moves the case in one transaction (F1)', async () => {
    const { service, eSignature, acceptances, lifecycle, dataSource } = setup();

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).resolves.toEqual({ applicationId: APPLICATION_ID, replayed: false });

    expect(eSignature.sign).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 't-1', idempotencyKey: KEY, signerReference: 'SYN-0001', documentReference: 'o-1', documentFingerprint: expect.stringMatching(/^[0-9a-f]{64}$/) }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(dataSource.transaction).toHaveBeenCalledTimes(1);
    expect(acceptances.record).toHaveBeenCalledWith(
      { tx: true },
      expect.objectContaining({ offerId: 'o-1', recordedBy: 'u-1', signatureReference: 'SIM-ES-0A1B2C3D4E5F', idempotencyKey: KEY }),
    );
    expect(lifecycle.move).toHaveBeenCalledWith(
      { tx: true },
      expect.objectContaining({
        from: ApplicationStatus.AutoApproved,
        to: ApplicationStatus.OfferAccepted,
        expectedVersion: 3,
        reason: 'Offer accepted by the borrower, recorded by Paolo Tan. Simulated e-signature SIM-ES-0A1B2C3D4E5F.',
        changes: {
          before: { status: 'AUTO_APPROVED' },
          after: expect.objectContaining({ status: 'OFFER_ACCEPTED', offerId: 'o-1', acceptanceId: 'x-1' }),
        },
      }),
    );
  });

  it('stores exactly the document reference and fingerprint it sent to the e-signature service, the accepted offer\'s own', async () => {
    const { service, eSignature, acceptances } = setup();

    await service.accept(paolo, APPLICATION_ID, request, KEY);

    const sent = eSignature.sign.mock.calls[0]?.[0] as { documentReference: string; documentFingerprint: string };
    const recorded = acceptances.record.mock.calls[0]?.[1] as { documentReference: string; documentFingerprint: string };
    expect(recorded.documentFingerprint).toBe(sent.documentFingerprint);
    expect(recorded.documentReference).toBe(sent.documentReference);
    expect(recorded.documentFingerprint).toBe(offerDocumentFingerprint(offer as never));
    expect(recorded.documentReference).toBe(offer.id);
  });

  it('moves an APPROVED case from APPROVED (F2)', async () => {
    const { service, lifecycle } = setup({ status: ApplicationStatus.Approved });

    await service.accept(paolo, APPLICATION_ID, request, KEY);

    expect(lifecycle.move).toHaveBeenCalledWith({ tx: true }, expect.objectContaining({ from: ApplicationStatus.Approved }));
  });

  it('answers a repeat of the same key, body and user as a replay and signs nothing', async () => {
    const stored = { applicationId: APPLICATION_ID, recordedBy: 'u-1', requestFingerprint: offerAcceptanceFingerprint(APPLICATION_ID, request) };
    const { service, eSignature, lifecycle } = setup({ storedByKey: stored });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).resolves.toEqual({ applicationId: APPLICATION_ID, replayed: true });

    expect(eSignature.sign).not.toHaveBeenCalled();
    expect(lifecycle.move).not.toHaveBeenCalled();
  });

  it('refuses the same key used for another case or by another user with IDEMPOTENCY_KEY_REUSED', async () => {
    const stored = { applicationId: 'other', recordedBy: 'u-1', requestFingerprint: offerAcceptanceFingerprint('other', request) };
    const { service, eSignature } = setup({ storedByKey: stored });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(IdempotencyKeyReusedError);
    expect(eSignature.sign).not.toHaveBeenCalled();
  });

  it('refuses a case outside the caller\'s view before signing', async () => {
    const { service, eSignature } = setup({ status: ApplicationStatus.Referred });

    await expect(service.accept(marco, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(RoleNotAllowedError);
    expect(eSignature.sign).not.toHaveBeenCalled();
  });

  it('refuses a stale version with CONCURRENT_UPDATE before the status, signing nothing', async () => {
    const { service, eSignature } = setup({ version: 4, status: ApplicationStatus.OfferAccepted });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
    expect(eSignature.sign).not.toHaveBeenCalled();
  });

  it('refuses a case that is not AUTO_APPROVED or APPROVED at the current version with INVALID_STATUS_TRANSITION', async () => {
    const { service, eSignature } = setup({ status: ApplicationStatus.OfferAccepted });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(InvalidStatusTransitionError);
    expect(eSignature.sign).not.toHaveBeenCalled();
  });

  it('refuses a case with no offer with the spec\'s detail, without asking the e-signature service', async () => {
    const { service, eSignature, acceptances } = setup({ offer: null });

    const attempt = service.accept(paolo, APPLICATION_ID, request, KEY);

    await expect(attempt).rejects.toBeInstanceOf(OfferNotAvailableError);
    await expect(attempt).rejects.toThrow("Prepare the offer before recording the borrower's acceptance.");
    expect(eSignature.sign).not.toHaveBeenCalled();
    expect(acceptances.record).not.toHaveBeenCalled();
  });

  it('answers an e-signature outage with the spec\'s 503 detail and records nothing', async () => {
    const { service, acceptances, lifecycle } = setup({ signImpl: jest.fn().mockRejectedValue(new ServiceUnavailableError('e_signature', 'outage')) });

    const attempt = service.accept(paolo, APPLICATION_ID, request, KEY);

    await expect(attempt).rejects.toBeInstanceOf(SimulatedServiceUnavailableError);
    await expect(attempt).rejects.toThrow('E-signature (simulated) is unavailable (outage). Nothing was recorded. Try again shortly.');
    expect(acceptances.record).not.toHaveBeenCalled();
    expect(lifecycle.move).not.toHaveBeenCalled();
  });

  it('answers an e-signature service that does not answer in time with cause "timeout"', async () => {
    const { service, acceptances } = setup({ signImpl: jest.fn(() => new Promise<never>(() => undefined)), timeoutMs: 50 });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toThrow(
      'E-signature (simulated) is unavailable (timeout). Nothing was recorded. Try again shortly.',
    );
    expect(acceptances.record).not.toHaveBeenCalled();
  });

  it('lets a lost race on the move through as CONCURRENT_UPDATE', async () => {
    const { service } = setup({ moveImpl: jest.fn().mockRejectedValue(new ConcurrentUpdateError()) });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('reads a unique violation on the application under another key as a lost race', async () => {
    const { service } = setup({ recordImpl: jest.fn().mockRejectedValue(uniqueViolation(OFFER_ACCEPTANCE_APPLICATION_CONSTRAINT)) });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toBeInstanceOf(ConcurrentUpdateError);
  });

  it('answers a unique violation on the key as a replay when the winner used the same key and body', async () => {
    const winner = { applicationId: APPLICATION_ID, recordedBy: 'u-1', requestFingerprint: offerAcceptanceFingerprint(APPLICATION_ID, request) };
    const { service, acceptances } = setup({ recordImpl: jest.fn().mockRejectedValue(uniqueViolation(OFFER_ACCEPTANCE_KEY_CONSTRAINT)) });
    acceptances.findByIdempotencyKey.mockResolvedValueOnce(null).mockResolvedValueOnce(winner);

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).resolves.toEqual({ applicationId: APPLICATION_ID, replayed: true });
  });

  it('rethrows any other failure', async () => {
    const failure = new Error('database down');
    const { service } = setup({ recordImpl: jest.fn().mockRejectedValue(failure) });

    await expect(service.accept(paolo, APPLICATION_ID, request, KEY)).rejects.toBe(failure);
  });
});
