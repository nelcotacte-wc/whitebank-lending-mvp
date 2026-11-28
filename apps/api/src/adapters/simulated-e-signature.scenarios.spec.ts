import {
  type OfferSignature,
  type PortCallOptions,
  ServiceUnavailableError,
  type SignOfferRequest,
} from '@whitebank-lending-mvp/contracts';
import { type Clock } from '@whitebank-lending-mvp/core';
import { SimulatedCreditBureauAdapter, SimulatedESignatureAdapter, SimulatedKycAmlAdapter, SimulatedServiceFaults } from './index';

const TENANT_ID = '00000000-0000-4000-8000-000000000001';
const NO_OPTIONS: PortCallOptions = {};
const REFERENCE_FORMAT = /^SIM-ES-[0-9A-F]{12}$/;

function signingRequest(overrides: Partial<SignOfferRequest> = {}): SignOfferRequest {
  return {
    tenantId: TENANT_ID,
    idempotencyKey: 'key-K',
    signerReference: 'SYN-0001', // Maria Santos
    documentReference: '00000000-0000-4000-8000-0000000000f1',
    documentFingerprint: 'a'.repeat(64),
    ...overrides,
  };
}

function fixedClock(iso: string): Clock {
  return { now: () => new Date(iso) };
}

function setUp(modes: ConstructorParameters<typeof SimulatedServiceFaults>[0] = {}, clock: Clock = fixedClock('2026-11-28T03:00:00.000Z')) {
  const faults = new SimulatedServiceFaults(modes);
  return {
    faults,
    esign: new SimulatedESignatureAdapter(faults, clock),
    bureau: new SimulatedCreditBureauAdapter(faults, clock),
    kyc: new SimulatedKycAmlAdapter(faults, clock),
  };
}

/** True once the promise has settled either way, after the microtask queue and a few macrotasks have drained. */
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

describe('simulated e-signature (simulated-e-signature spec)', () => {
  describe('Signing an offer', () => {
    it('returns a reference of "SIM-ES-" and exactly 12 upper-case hex characters for Maria Santos', async () => {
      const { esign } = setUp();

      const signature = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(signature.signatureReference).toMatch(REFERENCE_FORMAT);
      expect(signature.signatureReference).toHaveLength('SIM-ES-'.length + 12);
    });

    it('returns the provider name "Simulated e-signature"', async () => {
      const { esign } = setUp();

      const signature = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(signature.provider).toBe('Simulated e-signature');
    });

    it('labels the signature as simulated with the boolean true', async () => {
      const { esign } = setUp();

      const signature = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(signature.simulated).toBe(true);
    });

    it('returns the signing time from the clock as an ISO 8601 instant', async () => {
      const { esign } = setUp({}, fixedClock('2026-11-28T03:04:05.678Z'));

      const signature = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(signature.signedAt).toBe('2026-11-28T03:04:05.678Z');
      expect(new Date(signature.signedAt).toISOString()).toBe(signature.signedAt);
    });

    it('returns only the four documented fields, so nothing about the signer or the offer leaks into the result', async () => {
      const { esign } = setUp();

      const signature = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(Object.keys(signature).sort()).toEqual(['provider', 'signatureReference', 'signedAt', 'simulated']);
    });

    it('does not put the signer reference, the tenant or the key in the signature reference', async () => {
      const { esign } = setUp();

      const idempotencyKey = '00000000-0000-4000-8000-00000000abcd';

      const { signatureReference } = await esign.sign(signingRequest({ idempotencyKey }), NO_OPTIONS);

      expect(signatureReference).not.toContain('SYN-0001');
      expect(signatureReference).not.toContain(idempotencyKey);
      expect(signatureReference).not.toContain(idempotencyKey.replaceAll('-', '').toUpperCase());
      expect(signatureReference).not.toContain(TENANT_ID);
    });

    it.each(['k', 'key with spaces', '0'.repeat(64), 'ключ-🔑', "'; DROP TABLE offers; --", 'x'.repeat(10_000)])(
      'keeps the reference format for the idempotency key %#',
      async (idempotencyKey) => {
        const { esign } = setUp();

        const signature = await esign.sign(signingRequest({ idempotencyKey }), NO_OPTIONS);

        expect(signature.signatureReference).toMatch(REFERENCE_FORMAT);
      },
    );

    it('works with no call options at all', async () => {
      const { esign } = setUp();

      await expect(esign.sign(signingRequest())).resolves.toMatchObject({ simulated: true });
    });
  });

  describe('Same key twice', () => {
    it('gives the same reference when asked twice with the same key', async () => {
      const { esign } = setUp();

      const first = await esign.sign(signingRequest(), NO_OPTIONS);
      const second = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(second.signatureReference).toBe(first.signatureReference);
    });

    it('gives the same reference from a fresh adapter, so no state is needed between retries', async () => {
      const first = await setUp().esign.sign(signingRequest(), NO_OPTIONS);
      const second = await setUp().esign.sign(signingRequest(), NO_OPTIONS);

      expect(second.signatureReference).toBe(first.signatureReference);
    });

    it('gives the same reference when the retry comes later, though signedAt follows the clock', async () => {
      let current = new Date('2026-11-28T03:00:00.000Z');
      const { esign } = setUp({}, { now: () => current });

      const first = await esign.sign(signingRequest(), NO_OPTIONS);
      current = new Date('2026-11-28T03:00:09.000Z');
      const retry = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(retry.signatureReference).toBe(first.signatureReference);
      expect(retry.signedAt).toBe('2026-11-28T03:00:09.000Z');
    });

    it('gives the same reference to concurrent requests with the same key', async () => {
      const { esign } = setUp();

      const results: OfferSignature[] = await Promise.all(Array.from({ length: 20 }, () => esign.sign(signingRequest(), NO_OPTIONS)));

      expect(new Set(results.map((result) => result.signatureReference)).size).toBe(1);
    });

    it('gives the same reference for the same key even when another signer or offer is named', async () => {
      const { esign } = setUp();

      const first = await esign.sign(signingRequest(), NO_OPTIONS);
      const retry = await esign.sign(
        signingRequest({ signerReference: 'SYN-0002', documentReference: 'another-offer', documentFingerprint: 'b'.repeat(64) }),
        NO_OPTIONS,
      );

      expect(retry.signatureReference).toBe(first.signatureReference);
    });
  });

  describe('Different keys', () => {
    it('gives different references for key K1 and key K2', async () => {
      const { esign } = setUp();

      const first = await esign.sign(signingRequest({ idempotencyKey: 'K1' }), NO_OPTIONS);
      const second = await esign.sign(signingRequest({ idempotencyKey: 'K2' }), NO_OPTIONS);

      expect(second.signatureReference).not.toBe(first.signatureReference);
    });

    it('gives different references for keys that differ only in case', async () => {
      const { esign } = setUp();

      const lower = await esign.sign(signingRequest({ idempotencyKey: 'abc' }), NO_OPTIONS);
      const upper = await esign.sign(signingRequest({ idempotencyKey: 'ABC' }), NO_OPTIONS);

      expect(upper.signatureReference).not.toBe(lower.signatureReference);
    });

    it('gives different references for keys that differ only by trailing whitespace', async () => {
      const { esign } = setUp();

      const plain = await esign.sign(signingRequest({ idempotencyKey: 'K1' }), NO_OPTIONS);
      const padded = await esign.sign(signingRequest({ idempotencyKey: 'K1 ' }), NO_OPTIONS);

      expect(padded.signatureReference).not.toBe(plain.signatureReference);
    });

    it('gives 200 distinct keys 200 distinct, well-formed references', async () => {
      const { esign } = setUp();

      const references = await Promise.all(
        Array.from(
          { length: 200 },
          async (_unused, index) => (await esign.sign(signingRequest({ idempotencyKey: `key-${index}` }), NO_OPTIONS)).signatureReference,
        ),
      );

      expect(new Set(references).size).toBe(200);
      for (const reference of references) {
        expect(reference).toMatch(REFERENCE_FORMAT);
      }
    });

    it('lets only the key decide the reference: the same second key gives the same reference for another offer', async () => {
      const { esign } = setUp();

      const first = await esign.sign(signingRequest({ idempotencyKey: 'K1' }), NO_OPTIONS);
      const second = await esign.sign(signingRequest({ idempotencyKey: 'K2' }), NO_OPTIONS);
      const secondForOtherOffer = await esign.sign(signingRequest({ idempotencyKey: 'K2', documentReference: 'other' }), NO_OPTIONS);

      expect(second.signatureReference).not.toBe(first.signatureReference);
      expect(secondForOtherOffer.signatureReference).toBe(second.signatureReference);
    });
  });

  describe('E-signature in outage, bureau unaffected', () => {
    it('throws ServiceUnavailableError("e_signature", "outage")', async () => {
      const { esign } = setUp({ e_signature: 'outage' });

      const error = await esign.sign(signingRequest(), NO_OPTIONS).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(ServiceUnavailableError);
      expect(error).toMatchObject({ service: 'e_signature', cause: 'outage' });
    });

    it('fails at once without waiting for any abort signal', async () => {
      const { esign } = setUp({ e_signature: 'outage' });
      const outcome = esign.sign(signingRequest(), NO_OPTIONS).catch((error: unknown) => error);

      expect(await settlesWithin(outcome)).toBe(true);
      await expect(outcome).resolves.toBeInstanceOf(ServiceUnavailableError);
    });

    it('fails as outage even when the caller passes a live deadline signal', async () => {
      const { esign } = setUp({ e_signature: 'outage' });

      await expect(esign.sign(signingRequest(), { signal: new AbortController().signal })).rejects.toMatchObject({ cause: 'outage' });
    });

    it('produces no signature in outage: the caller gets a rejection, never a reference', async () => {
      const { esign } = setUp({ e_signature: 'outage' });

      const outcome = await esign.sign(signingRequest(), NO_OPTIONS).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );

      expect(outcome).not.toHaveProperty('value');
    });

    it('does not put the key, the signer or the tenant in the error message', async () => {
      const { esign } = setUp({ e_signature: 'outage' });

      const error = (await esign
        .sign(signingRequest({ idempotencyKey: 'secret-key-123' }), NO_OPTIONS)
        .catch((caught: unknown) => caught)) as Error;

      expect(error.message).not.toContain('secret-key-123');
      expect(error.message).not.toContain('SYN-0001');
      expect(error.message).not.toContain(TENANT_ID);
    });

    it('still answers the credit bureau while e-signature is in outage', async () => {
      const { bureau } = setUp({ e_signature: 'outage' });

      const report = await bureau.getReport({ tenantId: TENANT_ID, applicantId: 'applicant-1', customerRef: 'SYN-0001' }, NO_OPTIONS);

      expect(report).toMatchObject({ simulated: true, fileDepth: 'full' });
    });

    it('still answers KYC/AML while e-signature is in outage', async () => {
      const { kyc } = setUp({ e_signature: 'outage' });

      await expect(
        kyc.screen({ tenantId: TENANT_ID, applicantId: 'applicant-1', customerRef: 'SYN-0001' }, NO_OPTIONS),
      ).resolves.toMatchObject({ simulated: true });
    });

    it('leaves e-signature answering when only the bureau and KYC/AML are in outage', async () => {
      const { esign } = setUp({ credit_bureau: 'outage', kyc_aml: 'outage' });

      await expect(esign.sign(signingRequest(), NO_OPTIONS)).resolves.toMatchObject({ simulated: true });
    });

    it('leaves e-signature answering when the bureau is in timeout', async () => {
      const { esign } = setUp({ credit_bureau: 'timeout' });

      await expect(esign.sign(signingRequest(), NO_OPTIONS)).resolves.toMatchObject({ simulated: true });
    });

    it('recovers when the mode is set back to normal, with the same reference the key always gets', async () => {
      const { esign, faults } = setUp();
      const before = await esign.sign(signingRequest(), NO_OPTIONS);

      faults.setMode('e_signature', 'outage');
      await expect(esign.sign(signingRequest(), NO_OPTIONS)).rejects.toBeInstanceOf(ServiceUnavailableError);
      faults.setMode('e_signature', 'normal');
      const after = await esign.sign(signingRequest(), NO_OPTIONS);

      expect(after.signatureReference).toBe(before.signatureReference);
    });

    it('does not change the bureau or KYC/AML mode by putting e-signature in outage', () => {
      const { faults } = setUp({ e_signature: 'outage' });

      expect(faults.getMode('credit_bureau')).toBe('normal');
      expect(faults.getMode('kyc_aml')).toBe('normal');
    });
  });

  describe('Timeout (fault mode requirement)', () => {
    it('does not answer on its own while no deadline fires', async () => {
      const { esign } = setUp({ e_signature: 'timeout' });
      const controller = new AbortController();
      const outcome = esign.sign(signingRequest(), { signal: controller.signal }).then(
        () => 'answered',
        () => 'rejected',
      );

      expect(await settlesWithin(outcome)).toBe(false);

      controller.abort(new Error('deadline'));
      await expect(outcome).resolves.toBe('rejected');
    });

    it("rejects with the caller's abort reason when the deadline passes", async () => {
      const { esign } = setUp({ e_signature: 'timeout' });
      const controller = new AbortController();
      const outcome = esign.sign(signingRequest(), { signal: controller.signal }).catch((error: unknown) => error);

      controller.abort(new Error('deadline'));

      await expect(outcome).resolves.toEqual(new Error('deadline'));
    });

    it('rejects at once when the deadline had already passed', async () => {
      const { esign } = setUp({ e_signature: 'timeout' });

      await expect(esign.sign(signingRequest(), { signal: AbortSignal.abort(new Error('late')) })).rejects.toEqual(new Error('late'));
    });

    it('rejects with an Error when the signal was aborted with a non-Error reason', async () => {
      const { esign } = setUp({ e_signature: 'timeout' });

      const error = await esign.sign(signingRequest(), { signal: AbortSignal.abort('deadline text') }).catch((caught: unknown) => caught);

      expect(error).toBeInstanceOf(Error);
    });

    it('never produces a signature in timeout, even after the caller gave up', async () => {
      const { esign } = setUp({ e_signature: 'timeout' });
      const controller = new AbortController();
      const outcome = esign.sign(signingRequest(), { signal: controller.signal }).then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );

      controller.abort(new Error('deadline'));

      expect(await outcome).not.toHaveProperty('value');
    });

    it('leaves the bureau and KYC/AML answering while e-signature is in timeout', async () => {
      const { bureau, kyc } = setUp({ e_signature: 'timeout' });
      const ids = { tenantId: TENANT_ID, applicantId: 'applicant-1', customerRef: 'SYN-0001' };

      await expect(bureau.getReport(ids, NO_OPTIONS)).resolves.toMatchObject({ simulated: true });
      await expect(kyc.screen(ids, NO_OPTIONS)).resolves.toMatchObject({ simulated: true });
    });
  });
});
