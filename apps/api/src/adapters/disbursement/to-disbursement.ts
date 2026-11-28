import type { Disbursement } from '@whitebank-lending-mvp/contracts';
import { formatAmount } from '@whitebank-lending-mvp/core';
import type { DisbursementRecord } from './disbursement.entity';

export const DISBURSEMENT_PROVIDER = 'Simulated disbursement';

/**
 * The one place a stored disbursement becomes the port's result. A first call and a replay both
 * go through it, so a replay equals the first result. The account number is not on the row (it
 * holds the account's id), so the caller passes it.
 *
 * TODO(AIM-8, task 2.1, design D10): the destination is not stored yet, so the caller passes the request's
 * destination; 2.1 adds the column and reads it from the record, and this parameter goes away.
 */
export function toDisbursement(record: DisbursementRecord, accountNumber: string, destinationAccount: string): Disbursement {
  return {
    simulated: true,
    provider: DISBURSEMENT_PROVIDER,
    reference: record.reference,
    accountNumber,
    amount: formatAmount(record.amount),
    destinationAccount,
    disbursedAt: record.disbursedAt.toISOString(),
  };
}
