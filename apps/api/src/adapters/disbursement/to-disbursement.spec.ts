import { randomUUID } from 'node:crypto';
import { toDecimal } from '@whitebank-lending-mvp/core';
import { DisbursementRecord } from './disbursement.entity';
import { DISBURSEMENT_PROVIDER, toDisbursement } from './to-disbursement';

const ACCOUNT_NUMBER = 'SIM-LA-000001';
const DESTINATION = '100200300401';

function recordWith(destinationAccount: string | null): DisbursementRecord {
  return Object.assign(new DisbursementRecord(), {
    id: randomUUID(),
    reference: 'SIM-DB-000001',
    tenantId: randomUUID(),
    idempotencyKey: randomUUID(),
    loanAccountId: randomUUID(),
    amount: toDecimal('147000.00'),
    destinationAccount,
    disbursedAt: new Date('2026-11-28T02:00:00Z'),
  });
}

describe('toDisbursement', () => {
  it('maps the stored destination account through unchanged', () => {
    const result = toDisbursement(recordWith(DESTINATION), ACCOUNT_NUMBER);

    expect(result).toEqual({
      simulated: true,
      provider: DISBURSEMENT_PROVIDER,
      reference: 'SIM-DB-000001',
      accountNumber: ACCOUNT_NUMBER,
      amount: '147000.00',
      destinationAccount: DESTINATION,
      disbursedAt: '2026-11-28T02:00:00.000Z',
    });
  });

  it('refuses a stored row made before AIM-8 that has no destination account', () => {
    expect(() => toDisbursement(recordWith(null), ACCOUNT_NUMBER)).toThrow(Error);
  });

  it('carries no account number, amount or reference in the refusal message', () => {
    let message = '';
    try {
      toDisbursement(recordWith(null), ACCOUNT_NUMBER);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).not.toBe('');
    expect(message).not.toContain(ACCOUNT_NUMBER);
    expect(message).not.toContain('SIM-DB-000001');
    expect(message).not.toContain('147000');
    expect(message).not.toMatch(/\d{6,}/);
  });
});
