import type { CreateLoanAccountRequest, LoanQuoteRequest } from '@whitebank-lending-mvp/contracts';
import { isReference } from '../core-sim/is-reference';
import { isUuid } from '../core-sim/is-uuid';
import { invalidScheduleInputs } from './schedule/schedule-input';

/**
 * Names every schedule term that is invalid: the part of a create request that a quote shares.
 * Names only, never values. Empty when the terms are valid.
 */
export function invalidScheduleTerms(terms: LoanQuoteRequest, valueDate: string): readonly string[] {
  return invalidScheduleInputs({
    principal: terms.principal,
    monthlyAddOnRatePercent: terms.monthlyAddOnRatePercent,
    processingFeeRatePercent: terms.processingFeeRatePercent,
    tenorMonths: terms.tenorMonths,
    valueDate,
  });
}

/**
 * Names every field of a create request that is invalid (spec: "Invalid create requests are
 * refused without storing anything"). Names only, never values. Empty when the request is valid.
 */
export function invalidCreateFields(request: CreateLoanAccountRequest, valueDate: string): readonly string[] {
  const invalid: string[] = [];
  if (!isUuid(request.tenantId)) invalid.push('tenantId');
  if (!isUuid(request.idempotencyKey)) invalid.push('idempotencyKey');
  if (!isReference(request.externalReference)) invalid.push('externalReference');
  if (!isReference(request.borrowerReference)) invalid.push('borrowerReference');
  invalid.push(...invalidScheduleTerms(request, valueDate));
  return invalid;
}
