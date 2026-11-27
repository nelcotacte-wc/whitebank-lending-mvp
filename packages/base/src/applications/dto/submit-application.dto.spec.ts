import { ConsentType, INPUT_MESSAGES, toFieldErrors } from '@whitebank-lending-mvp/core';
import { validate } from 'class-validator';
import { SubmitApplicationDto } from './submit-application.dto';

const valid = {
  applicantId: 'a1000000-0000-4000-8000-000000000301',
  amount: '150000.00',
  tenorMonths: 24,
  declaredMonthlyIncome: '85000.00',
  verifiedMonthlyIncome: '85000.00',
  consents: [ConsentType.CreditBureauCheck, ConsentType.DataProcessing, ConsentType.TermsAndConditions],
};

function without(body: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  return Object.fromEntries(Object.entries(body).filter(([key]) => !keys.includes(key)));
}

async function fieldErrorsFor(body: Record<string, unknown>): Promise<{ field: string; message: string }[]> {
  const dto = Object.assign(new SubmitApplicationDto(), body);
  return toFieldErrors(await validate(dto)).map(({ field, message }) => ({ field, message }));
}

describe('SubmitApplicationDto (loan-applications spec, input validation)', () => {
  it('accepts a complete, valid body', async () => {
    expect(await fieldErrorsFor(valid)).toEqual([]);
  });

  it.each(['20000', '19999.99', '500000.01', '1', '0.01', '9999999999999.99'])('accepts the amount "%s" (limits are the service\'s job)', async (amount) => {
    expect(await fieldErrorsFor({ ...valid, amount })).toEqual([]);
  });

  it.each([
    ['a JSON number', 150000],
    ['three decimals', '150000.005'],
    ['a comma', '150,000.00'],
    ['a sign', '-150000.00'],
    ['too many digits', '12345678901234'],
    ['an empty string', ''],
    ['text', 'abc'],
  ])('refuses an amount given as %s', async (_name, amount) => {
    expect(await fieldErrorsFor({ ...valid, amount })).toEqual([
      { field: 'amount', message: INPUT_MESSAGES.amountInvalid },
    ]);
  });

  it('asks for a missing amount, not for a better format', async () => {
    expect(await fieldErrorsFor(without(valid, 'amount'))).toEqual([{ field: 'amount', message: INPUT_MESSAGES.amountRequired }]);
  });

  it('reads "Enter declared monthly income." when declared income is missing', async () => {
    expect(await fieldErrorsFor(without(valid, 'declaredMonthlyIncome'))).toEqual([
      { field: 'declaredMonthlyIncome', message: 'Enter declared monthly income.' },
    ]);
  });

  it('asks for a missing verified income, applicant and tenor', async () => {
    expect(await fieldErrorsFor(without(valid, 'verifiedMonthlyIncome', 'applicantId', 'tenorMonths'))).toEqual(
      expect.arrayContaining([
        { field: 'verifiedMonthlyIncome', message: INPUT_MESSAGES.verifiedIncomeRequired },
        { field: 'applicantId', message: INPUT_MESSAGES.applicantRequired },
        { field: 'tenorMonths', message: INPUT_MESSAGES.tenorRequired },
      ]),
    );
  });

  it.each([
    ['zero', '0.00'],
    ['zero without decimals', '0'],
    ['above the maximum', '10000000.01'],
    ['a JSON number', 85000],
    ['three decimals', '85000.001'],
  ])('refuses verified income that is %s', async (_name, verifiedMonthlyIncome) => {
    expect(await fieldErrorsFor({ ...valid, verifiedMonthlyIncome })).toEqual([
      { field: 'verifiedMonthlyIncome', message: INPUT_MESSAGES.incomeInvalid },
    ]);
  });

  it('accepts income of exactly ₱10,000,000.00', async () => {
    expect(await fieldErrorsFor({ ...valid, declaredMonthlyIncome: '10000000.00' })).toEqual([]);
  });

  it.each([24.5, '24', null])('refuses a tenor of %p', async (tenorMonths) => {
    const errors = await fieldErrorsFor({ ...valid, tenorMonths });
    expect(errors).toHaveLength(1);
    expect(errors[0]?.field).toBe('tenorMonths');
  });

  it('refuses an applicant id that is not a UUID with the "choose a listed applicant" message', async () => {
    expect(await fieldErrorsFor({ ...valid, applicantId: 'maria' })).toEqual([
      { field: 'applicantId', message: INPUT_MESSAGES.applicantUnknown },
    ]);
  });

  it.each([
    ['not an array', 'credit_bureau_check'],
    ['an unknown consent', ['credit_bureau_check', 'marketing']],
  ])('refuses consents that are %s', async (_name, consents) => {
    expect(await fieldErrorsFor({ ...valid, consents })).toEqual([
      { field: 'consents', message: INPUT_MESSAGES.consentsRequired },
    ]);
  });

  it('leaves "all three given" to the service, so a shorter list is valid here', async () => {
    expect(await fieldErrorsFor({ ...valid, consents: [ConsentType.DataProcessing] })).toEqual([]);
  });
});
