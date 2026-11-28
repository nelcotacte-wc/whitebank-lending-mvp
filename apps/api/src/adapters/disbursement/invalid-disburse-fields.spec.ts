import type { DisburseRequest } from '@whitebank-lending-mvp/contracts';
import { invalidDisburseFields, isValidDisbursementAmount } from './invalid-disburse-fields';

const request: DisburseRequest = {
  tenantId: '11111111-1111-4111-8111-111111111111',
  idempotencyKey: '22222222-2222-4222-8222-222222222222',
  accountNumber: 'SIM-LA-000001',
  amount: '117600.00',
  destinationAccount: '100200300401',
};

describe('isValidDisbursementAmount', () => {
  it.each(['117600.00', '120000', '0.01', '5.5'])('accepts %s', (amount) => {
    expect(isValidDisbursementAmount(amount)).toBe(true);
  });

  it.each(['0', '0.00', '117600.005', '-1.00', '1e3', '', ' 1.00', '1,000.00', 'abc'])('refuses "%s"', (amount) => {
    expect(isValidDisbursementAmount(amount)).toBe(false);
  });

  it('refuses a value that is not a string', () => {
    expect(isValidDisbursementAmount(117600)).toBe(false);
    expect(isValidDisbursementAmount(undefined)).toBe(false);
  });
});

describe('invalidDisburseFields', () => {
  it('is empty for a valid request', () => {
    expect(invalidDisburseFields(request)).toEqual([]);
  });

  it('names the amount when it is zero', () => {
    expect(invalidDisburseFields({ ...request, amount: '0.00' })).toEqual(['amount']);
  });

  it('names the amount when it has three decimal places', () => {
    expect(invalidDisburseFields({ ...request, amount: '117600.005' })).toEqual(['amount']);
  });

  it('names an empty account number', () => {
    expect(invalidDisburseFields({ ...request, accountNumber: '' })).toEqual(['accountNumber']);
  });

  it('accepts an account number of 64 characters and names one of 65', () => {
    expect(invalidDisburseFields({ ...request, accountNumber: 'x'.repeat(64) })).toEqual([]);
    expect(invalidDisburseFields({ ...request, accountNumber: 'x'.repeat(65) })).toEqual(['accountNumber']);
  });

  it('names an account number that is not a string', () => {
    expect(invalidDisburseFields({ ...request, accountNumber: 123 as unknown as string })).toEqual(['accountNumber']);
  });

  it('names a tenant and a key that are not UUIDs', () => {
    expect(invalidDisburseFields({ ...request, tenantId: 'tenant-1', idempotencyKey: 'key-1' })).toEqual(['tenantId', 'idempotencyKey']);
  });

  it.each<[string, unknown]>([
    ['a number', 100200300401],
    ['null', null],
    ['a value with a trailing line feed', '100200300401\n'],
    ['a value with a leading space', ' 100200300401'],
    ['full-width digits', '１００２００３００４０１'],
    ['Arabic-Indic digits', '٠١٢٣٤٥٦٧٨٩٠١'],
  ])('names the destination account when it is %s', (_name, destinationAccount) => {
    expect(invalidDisburseFields({ ...request, destinationAccount: destinationAccount as string })).toEqual(['destinationAccount']);
  });

  it('names the destination account alongside any other invalid field, in order', () => {
    expect(invalidDisburseFields({ ...request, amount: '0.00', destinationAccount: '123' })).toEqual(['amount', 'destinationAccount']);
  });

  it('never puts the destination account value in the names', () => {
    expect(JSON.stringify(invalidDisburseFields({ ...request, destinationAccount: '123456789' }))).not.toContain('123456789');
  });

  it('names every invalid field at once, and never a value', () => {
    const fields = invalidDisburseFields({ tenantId: 'x', idempotencyKey: 'y', accountNumber: '', amount: '-5', destinationAccount: '100200300401' });

    expect(fields).toEqual(['tenantId', 'idempotencyKey', 'accountNumber', 'amount']);
  });
});
