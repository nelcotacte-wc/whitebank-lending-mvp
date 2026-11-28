import { createHash } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  type ESignaturePort,
  type OfferSignature,
  type PortCallOptions,
  SIMULATED_E_SIGNATURE_PROVIDER,
  type SignOfferRequest,
} from '@whitebank-lending-mvp/contracts';
import { CLOCK, type Clock } from '@whitebank-lending-mvp/core';
import { applyFaultMode } from '../simulated-fault';
import { SimulatedServiceFaults } from '../simulated-service-faults';

const REFERENCE_PREFIX = 'SIM-ES-';
const REFERENCE_HEX_LENGTH = 12;

/**
 * Simulated e-signature: the reference is derived from the tenant and the idempotency key, so a
 * retried acceptance gets the same one with no state kept (design D5). Never a real provider.
 */
@Injectable()
export class SimulatedESignatureAdapter implements ESignaturePort {
  constructor(
    @Inject(SimulatedServiceFaults) private readonly faults: SimulatedServiceFaults,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async sign(request: SignOfferRequest, options: PortCallOptions = {}): Promise<OfferSignature> {
    await applyFaultMode(this.faults, 'e_signature', options);
    return {
      simulated: true,
      provider: SIMULATED_E_SIGNATURE_PROVIDER,
      signatureReference: signatureReferenceFor(request.tenantId, request.idempotencyKey),
      signedAt: this.clock.now().toISOString(),
    };
  }
}

function signatureReferenceFor(tenantId: string, idempotencyKey: string): string {
  const digest = createHash('sha256').update(`${tenantId}:${idempotencyKey}`).digest('hex');
  return `${REFERENCE_PREFIX}${digest.slice(0, REFERENCE_HEX_LENGTH).toUpperCase()}`;
}
