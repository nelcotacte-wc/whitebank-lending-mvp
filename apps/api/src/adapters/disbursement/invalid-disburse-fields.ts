import type { DisburseRequest } from '@whitebank-lending-mvp/contracts';
import { toDecimal } from '@whitebank-lending-mvp/core';
import { AMOUNT_FORMAT } from '../core-sim/decimal-format';
import { isReference } from '../core-sim/is-reference';
import { isUuid } from '../core-sim/is-uuid';

/** A synthetic destination account number: 10 to 16 digits, 0 to 9 only (design D10). */
const DESTINATION_ACCOUNT_FORMAT = /^[0-9]{10,16}$/;

/** A decimal string greater than zero with at most two decimal places (ADR-001 R3). */
export function isValidDisbursementAmount(value: unknown): boolean {
  return typeof value === 'string' && AMOUNT_FORMAT.test(value) && toDecimal(value).greaterThan(0);
}

/**
 * Names every field of a disburse request that is invalid (spec: "The amount must be positive,
 * exact and no more than the principal"). Names only, never values. Empty when the request is
 * valid. The principal check needs the stored account, so the adapter does that one.
 */
export function invalidDisburseFields(request: DisburseRequest): readonly string[] {
  const invalid: string[] = [];
  if (!isUuid(request.tenantId)) invalid.push('tenantId');
  if (!isUuid(request.idempotencyKey)) invalid.push('idempotencyKey');
  if (!isReference(request.accountNumber)) invalid.push('accountNumber');
  if (!isValidDisbursementAmount(request.amount)) invalid.push('amount');
  if (typeof request.destinationAccount !== 'string' || !DESTINATION_ACCOUNT_FORMAT.test(request.destinationAccount)) {
    invalid.push('destinationAccount');
  }
  return invalid;
}
