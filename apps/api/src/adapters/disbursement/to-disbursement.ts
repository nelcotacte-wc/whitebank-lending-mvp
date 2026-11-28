import type { Disbursement } from '@whitebank-lending-mvp/contracts';
import { formatAmount } from '@whitebank-lending-mvp/core';
import type { DisbursementRecord } from './disbursement.entity';

export const DISBURSEMENT_PROVIDER = 'Simulated disbursement';

/**
 * The one place a stored disbursement becomes the port's result. A first call and a replay both
 * go through it, so a replay equals the first result, destination account included (design D10).
 * The account number is not on the row (it holds the account's id), so the caller passes it.
 * A row made before AIM-8 has no destination, and the port promises one, so it is refused here
 * instead of being returned with an invented value.
 */
export function toDisbursement(record: DisbursementRecord, accountNumber: string): Disbursement {
  if (record.destinationAccount === null) {
    throw new Error('The stored disbursement has no destination account (a row made before AIM-8)');
  }
  return {
    simulated: true,
    provider: DISBURSEMENT_PROVIDER,
    reference: record.reference,
    accountNumber,
    amount: formatAmount(record.amount),
    destinationAccount: record.destinationAccount,
    disbursedAt: record.disbursedAt.toISOString(),
  };
}
