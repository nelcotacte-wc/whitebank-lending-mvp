import { toDecimal } from '@whitebank-lending-mvp/core';
import type { LoanAccountRecord } from './loan-account.entity';
import type { ScheduleLineRecord } from './schedule-line.entity';
import { toLoanAccount } from './to-loan-account';

const loanAccountId = '00000000-0000-4000-8000-000000000001';

const account: LoanAccountRecord = {
  id: loanAccountId,
  accountNumber: 'SIM-LA-000001',
  tenantId: '00000000-0000-4000-8000-000000000002',
  idempotencyKey: '00000000-0000-4000-8000-000000000003',
  externalReference: 'EXT-0001',
  borrowerReference: 'BORROWER-0001',
  principal: toDecimal('3000.00'),
  tenorMonths: 3,
  monthlyAddOnRate: toDecimal('1.6'),
  processingFeeRate: toDecimal('2'),
  interest: toDecimal('144.00'),
  totalOfPayments: toDecimal('3144.00'),
  processingFee: toDecimal('60.00'),
  valueDate: '2026-01-15',
  maturityDate: '2026-04-15',
  createdAt: new Date('2026-01-15T00:00:00Z'),
};

// Each line has its own due date and amounts, so a line that drifts from its number shows up.
function line(
  instalmentNumber: number,
  dueDate: string,
  instalment: string,
  principalPart: string,
  interestPart: string,
): ScheduleLineRecord {
  return {
    loanAccountId,
    instalmentNumber,
    dueDate,
    instalment: toDecimal(instalment),
    principalPart: toDecimal(principalPart),
    interestPart: toDecimal(interestPart),
  };
}

const first = line(1, '2026-02-15', '1048.00', '1000.00', '48.00');
const second = line(2, '2026-03-15', '1049.00', '1001.00', '48.00');
const third = line(3, '2026-04-15', '1047.00', '999.00', '48.00');

const expectedSchedule = [
  { instalmentNumber: 1, dueDate: '2026-02-15', instalment: '1048.00', principalPart: '1000.00', interestPart: '48.00' },
  { instalmentNumber: 2, dueDate: '2026-03-15', instalment: '1049.00', principalPart: '1001.00', interestPart: '48.00' },
  { instalmentNumber: 3, dueDate: '2026-04-15', instalment: '1047.00', principalPart: '999.00', interestPart: '48.00' },
];

describe('toLoanAccount', () => {
  it.each([
    ['in order', [first, second, third]],
    ['in reverse order', [third, second, first]],
    ['shuffled', [second, third, first]],
  ])('returns the schedule ordered by instalment number when the lines come %s', (_case, lines) => {
    const loanAccount = toLoanAccount(account, lines);

    expect(loanAccount.schedule.map((entry) => entry.instalmentNumber)).toEqual([1, 2, 3]);
    expect(loanAccount.schedule).toEqual(expectedSchedule);
  });

  it('does not reorder the array it was given', () => {
    const lines = [third, first, second];

    toLoanAccount(account, lines);

    expect(lines).toEqual([third, first, second]);
  });
});
