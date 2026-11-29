import { RecheckNotAvailableError } from '../errors';
import { PROBLEMS, problemType } from './problem-codes';
import {
  RECHECK_MESSAGES,
  RECHECK_RESULT_TEXT,
  RECHECK_SERVICE_LABELS,
  recheckUnavailableText,
} from './recheck';
import { NOT_APPROVABLE_TEXT, NotApprovableReason } from './review';

// The expected wording below is copied from the Scenarios of the AIM-27 spec
// deltas (decision-recheck, referral-recommendation), not from the implementation.

const CREDIT_BUREAU = 'Credit bureau';
const KYC_AML = 'KYC/AML';

describe('decision-recheck › "Re-check results read plainly"', () => {
  it.each([
    [CREDIT_BUREAU, 'Credit bureau re-checked: no referral reasons remain'],
    [KYC_AML, 'KYC/AML re-checked: no referral reasons remain'],
  ])('reads an AUTO_APPROVED re-check of %s as "no referral reasons remain"', (service, expected) => {
    expect(RECHECK_RESULT_TEXT.AUTO_APPROVED(service)).toBe(expected);
  });

  it.each([
    [CREDIT_BUREAU, 'Credit bureau re-checked: still referred'],
    [KYC_AML, 'KYC/AML re-checked: still referred'],
  ])('reads a REFERRED re-check of %s as "still referred"', (service, expected) => {
    expect(RECHECK_RESULT_TEXT.REFERRED(service)).toBe(expected);
  });

  it.each([
    [CREDIT_BUREAU, 'Credit bureau re-checked: found a reason to decline'],
    [KYC_AML, 'KYC/AML re-checked: found a reason to decline'],
  ])('reads an AUTO_DECLINED re-check of %s as "found a reason to decline"', (service, expected) => {
    expect(RECHECK_RESULT_TEXT.AUTO_DECLINED(service)).toBe(expected);
  });

  it('has wording for exactly the three outcomes', () => {
    expect(Object.keys(RECHECK_RESULT_TEXT).sort()).toEqual(['AUTO_APPROVED', 'AUTO_DECLINED', 'REFERRED']);
  });

  it('names the services "Credit bureau" and "KYC/AML"', () => {
    expect(RECHECK_SERVICE_LABELS.credit_bureau).toBe(CREDIT_BUREAU);
    expect(RECHECK_SERVICE_LABELS.kyc_aml).toBe(KYC_AML);
  });

  it.each(['AUTO_APPROVED', 'REFERRED', 'AUTO_DECLINED'] as const)(
    'does not read a %s re-check as a case status',
    (outcome) => {
      const line = RECHECK_RESULT_TEXT[outcome](CREDIT_BUREAU);

      expect(line).not.toMatch(/^(approved|declined|referred|recommended)\b/i);
      expect(line).not.toContain('Referred for review');
      expect(line).toContain('re-checked');
    },
  );
});

describe('decision-recheck › "Bureau still in outage"', () => {
  it('words the 503 detail for the credit bureau in outage exactly as the Scenario does', () => {
    expect(recheckUnavailableText(CREDIT_BUREAU, 'outage')).toBe(
      'Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.',
    );
  });

  it('names the cause "timeout" when the service did not answer in time', () => {
    expect(recheckUnavailableText(CREDIT_BUREAU, 'timeout')).toBe(
      'Credit bureau (simulated) is still unavailable (timeout). Nothing was changed. Try again when it is back.',
    );
  });

  it('names KYC/AML when that is the service that is still down', () => {
    expect(recheckUnavailableText(KYC_AML, 'outage')).toBe(
      'KYC/AML (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.',
    );
  });

  it('says it is simulated, that nothing changed and to try again', () => {
    const detail = recheckUnavailableText(CREDIT_BUREAU, 'outage');

    expect(detail).toContain('(simulated)');
    expect(detail).toContain('Nothing was changed.');
    expect(detail).toContain('Try again when it is back.');
  });
});

describe('referral-recommendation › NOT_APPROVABLE wording', () => {
  it('words the refusal on a case referred because the bureau was unavailable', () => {
    expect(NOT_APPROVABLE_TEXT[NotApprovableReason.NoGrade]).toBe(
      "This case has no risk grade because the credit bureau was unavailable, so it can't be priced or approved yet. Re-check the credit bureau once it is back, or recommend a decline.",
    );
  });

  it('words the refusal on a case referred because KYC/AML was unavailable', () => {
    expect(NOT_APPROVABLE_TEXT[NotApprovableReason.ScreeningNotRun]).toBe(
      "The sanctions screening did not run because the KYC/AML service was unavailable, so this case can't be approved yet. Re-check KYC/AML once it is back, or recommend a decline.",
    );
  });

  it('words the refusal on a case whose re-check found a reason to decline', () => {
    expect(NOT_APPROVABLE_TEXT[NotApprovableReason.RecheckDeclined]).toBe(
      "The re-check found a reason to decline this case, so it can't be approved. Recommend a decline.",
    );
  });

  it('says the identity was not verified when it was not', () => {
    expect(NOT_APPROVABLE_TEXT[NotApprovableReason.IdentityNotVerified]).toMatch(/identity was not verified/i);
  });

  it('no longer tells staff to let the applicant apply again for an outage referral', () => {
    expect(NOT_APPROVABLE_TEXT[NotApprovableReason.NoGrade]).not.toContain('apply again');
    expect(NOT_APPROVABLE_TEXT[NotApprovableReason.ScreeningNotRun]).not.toContain('apply again');
  });
});

describe('decision-recheck › "Case not referred" and RECHECK_NOT_AVAILABLE', () => {
  const NOT_AVAILABLE_DETAIL =
    'A re-check is only for a referred case whose decision recorded this simulated service as unavailable.';

  it('words the detail exactly as the Scenario does', () => {
    expect(RECHECK_MESSAGES.notAvailable).toBe(NOT_AVAILABLE_DETAIL);
  });

  it('carries the same detail on the error the API raises', () => {
    const error = new RecheckNotAvailableError();

    expect(error.code).toBe('RECHECK_NOT_AVAILABLE');
    expect(error.detail).toBe(NOT_AVAILABLE_DETAIL);
  });

  it('is a 409 problem', () => {
    expect(PROBLEMS.RECHECK_NOT_AVAILABLE.status).toBe(409);
  });

  it('has the title "Re-check not available" and its own problem type', () => {
    expect(PROBLEMS.RECHECK_NOT_AVAILABLE.title).toBe('Re-check not available');
    expect(problemType('RECHECK_NOT_AVAILABLE')).toBe('/problems/recheck-not-available');
  });
});
