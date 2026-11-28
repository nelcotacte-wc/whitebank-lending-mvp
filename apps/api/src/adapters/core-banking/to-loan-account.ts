import type { LoanAccount, ScheduleLine } from '@whitebank-lending-mvp/contracts';
import { formatAmount } from '@whitebank-lending-mvp/core';
import { formatRate } from '../core-sim/decimal-format';
import type { LoanAccountRecord } from './loan-account.entity';
import type { ScheduleLineRecord } from './schedule-line.entity';

export const CORE_BANKING_PROVIDER = 'Simulated core banking';

function toScheduleLine(line: ScheduleLineRecord): ScheduleLine {
  return {
    instalmentNumber: line.instalmentNumber,
    dueDate: line.dueDate,
    instalment: formatAmount(line.instalment),
    principalPart: formatAmount(line.principalPart),
    interestPart: formatAmount(line.interestPart),
  };
}

/**
 * The one place a stored account becomes the port's result. Creation and reading both go through
 * it, so a read always equals the creation result (spec: "Read back equals the creation result").
 * It also orders the schedule by instalment number, so callers may pass the lines in any order.
 */
export function toLoanAccount(account: LoanAccountRecord, lines: readonly ScheduleLineRecord[]): LoanAccount {
  return {
    simulated: true,
    provider: CORE_BANKING_PROVIDER,
    reference: account.accountNumber,
    accountNumber: account.accountNumber,
    externalReference: account.externalReference,
    borrowerReference: account.borrowerReference,
    principal: formatAmount(account.principal),
    tenorMonths: account.tenorMonths,
    monthlyAddOnRatePercent: formatRate(account.monthlyAddOnRate),
    processingFeeRatePercent: formatRate(account.processingFeeRate),
    interest: formatAmount(account.interest),
    totalOfPayments: formatAmount(account.totalOfPayments),
    processingFee: formatAmount(account.processingFee),
    valueDate: account.valueDate,
    maturityDate: account.maturityDate,
    createdAt: account.createdAt.toISOString(),
    schedule: [...lines].sort((a, b) => a.instalmentNumber - b.instalmentNumber).map(toScheduleLine),
  };
}
