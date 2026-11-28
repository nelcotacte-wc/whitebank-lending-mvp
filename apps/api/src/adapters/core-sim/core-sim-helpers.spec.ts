import { ServiceRejectedError } from '@whitebank-lending-mvp/contracts';
import { QueryFailedError } from 'typeorm';
import { CoreSimRecordMissingError } from './core-sim-record-missing.error';
import { AMOUNT_FORMAT, RATE_FORMAT } from './decimal-format';
import { isReference } from './is-reference';
import { isUuid } from './is-uuid';
import { rejectInvalid } from './reject-invalid';
import { isUniqueViolation, UNIQUE_VIOLATION } from './unique-violation';

describe('isUuid', () => {
  it.each(['11111111-1111-4111-8111-111111111111', 'AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA'])('accepts %s', (value) => {
    expect(isUuid(value)).toBe(true);
  });

  it.each(['', 'tenant-1', '11111111111141118111111111111111', '11111111-1111-4111-8111-11111111111g'])(
    'refuses "%s"',
    (value) => {
      expect(isUuid(value)).toBe(false);
    },
  );

  it('refuses a value that is not a string', () => {
    expect(isUuid(undefined)).toBe(false);
    expect(isUuid(null)).toBe(false);
    expect(isUuid(42)).toBe(false);
  });
});

describe('isReference', () => {
  it('accepts 1 to 64 characters', () => {
    expect(isReference('x')).toBe(true);
    expect(isReference('x'.repeat(64))).toBe(true);
  });

  it('refuses an empty string and 65 characters', () => {
    expect(isReference('')).toBe(false);
    expect(isReference('x'.repeat(65))).toBe(false);
  });

  it('accepts a normal account number and every visible ASCII character', () => {
    expect(isReference('SIM-LA-000001')).toBe(true);
    expect(isReference('!~')).toBe(true);
  });

  it.each([
    ['a NUL character', 'SIM-LA-\u0000000001'],
    ['a space', 'SIM LA 000001'],
    ['a leading space', ' SIM-LA-000001'],
    ['a tab', 'SIM-LA-\t000001'],
    ['a newline at the end', 'SIM-LA-000001\n'],
    ['a DEL character', 'SIM-LA-\u007f000001'],
    ['a non-ASCII character', 'SIM-LA-00000é'],
  ])('refuses %s', (_label, value) => {
    expect(isReference(value)).toBe(false);
  });

  it('refuses a value that is not a string', () => {
    expect(isReference(undefined)).toBe(false);
    expect(isReference(null)).toBe(false);
    expect(isReference(123)).toBe(false);
    expect(isReference(['SIM-LA-000001'])).toBe(false);
  });
});

describe('decimal formats', () => {
  it.each(['0', '1', '117600.00', '0.5', '5.55'])('AMOUNT_FORMAT accepts %s', (value) => {
    expect(AMOUNT_FORMAT.test(value)).toBe(true);
  });

  it.each(['', '-1', '1.', '.5', '1.005', '1e3', ' 1', '1,000.00'])('AMOUNT_FORMAT refuses "%s"', (value) => {
    expect(AMOUNT_FORMAT.test(value)).toBe(false);
  });

  it('RATE_FORMAT allows four decimal places but not five', () => {
    expect(RATE_FORMAT.test('1.6')).toBe(true);
    expect(RATE_FORMAT.test('1.2345')).toBe(true);
    expect(RATE_FORMAT.test('1.23456')).toBe(false);
  });
});

describe('isUniqueViolation', () => {
  const failed = (code: string): QueryFailedError => new QueryFailedError('INSERT', [], Object.assign(new Error('driver'), { code }));

  it('is true for a query that failed with SQLSTATE 23505', () => {
    expect(UNIQUE_VIOLATION).toBe('23505');
    expect(isUniqueViolation(failed('23505'))).toBe(true);
  });

  it('is false for another SQLSTATE', () => {
    expect(isUniqueViolation(failed('23503'))).toBe(false);
  });

  it('is false for an error that is not a failed query, even with the same code', () => {
    expect(isUniqueViolation(Object.assign(new Error('x'), { code: '23505' }))).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
  });
});

describe('rejectInvalid', () => {
  it('builds an INVALID_REQUEST rejection for the service that names the fields', () => {
    const error = rejectInvalid('disbursement', ['amount', 'accountNumber']);

    expect(error).toBeInstanceOf(ServiceRejectedError);
    expect(error.service).toBe('disbursement');
    expect(error.code).toBe('INVALID_REQUEST');
    expect(error.details.fields).toEqual(['amount', 'accountNumber']);
  });
});

describe('CoreSimRecordMissingError', () => {
  it('has its own name and names the kind of record, never a value', () => {
    const error = new CoreSimRecordMissingError('loan account');

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('CoreSimRecordMissingError');
    expect(error.record).toBe('loan account');
    expect(error.message).toBe('The ledger refers to a loan account that is not stored');
  });
});
