import { REVIEW_MESSAGES } from '../api/review';
import { Role } from '../api/roles';
import {
  AuthorityExceededError,
  DomainError,
  NotApprovableError,
  OfferNotAvailableError,
  RecheckNotAvailableError,
  RecheckServiceUnavailableError,
  RetryNotAvailableError,
  RoleNotAllowedError,
  SelfApprovalNotAllowedError,
  SelfCheckNotAllowedError,
  SimulatedServiceUnavailableError,
  TooManyModeChangesError,
} from './domain-error';

describe('TooManyModeChangesError (simulated-service-modes spec: mode changes are rate-limited)', () => {
  it('carries its own code and the seconds to wait, and says how long to wait', () => {
    const error = new TooManyModeChangesError(42);

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('TOO_MANY_MODE_CHANGES');
    expect(error.retryAfterSeconds).toBe(42);
    expect(error.detail).toBe('Too many mode changes. Wait 42 seconds before trying again.');
  });

  it('reads "1 second" for a one second wait', () => {
    expect(new TooManyModeChangesError(1).detail).toContain('Wait 1 second before');
  });
});

describe('RoleNotAllowedError', () => {
  it('uses the default wording with the role label', () => {
    expect(new RoleNotAllowedError(Role.Approver).detail).toBe(
      'Your role (Approver) cannot use this. Sign in with an account that has access.',
    );
  });

  it('uses the detail it is given, for a case outside the role\'s view', () => {
    const error = new RoleNotAllowedError(Role.Approver, "Your role (Approver) can't open this case at its current stage.");

    expect(error.code).toBe('ROLE_NOT_ALLOWED');
    expect(error.detail).toBe("Your role (Approver) can't open this case at its current stage.");
  });
});

describe('review and offer errors', () => {
  it('carry their problem codes and the detail they are given', () => {
    const authority = new AuthorityExceededError('You have no approval authority recorded.');
    const approvable = new NotApprovableError('This case has no risk grade.');
    const offer = new OfferNotAvailableError("Prepare the offer before recording the borrower's acceptance.");

    expect([authority.code, approvable.code, offer.code]).toEqual([
      'AUTHORITY_EXCEEDED',
      'NOT_APPROVABLE',
      'OFFER_NOT_AVAILABLE',
    ]);
    expect(authority.detail).toBe('You have no approval authority recorded.');
    expect(approvable.detail).toBe('This case has no risk grade.');
    expect(offer.detail).toBe("Prepare the offer before recording the borrower's acceptance.");
  });

  it('words a self-approval refusal as the spec does', () => {
    const error = new SelfApprovalNotAllowedError();

    expect(error.code).toBe('SELF_APPROVAL_NOT_ALLOWED');
    expect(error.detail).toBe('You made this recommendation, so another approver must decide it.');
  });
});

describe('SimulatedServiceUnavailableError', () => {
  it('words a core banking outage as the loan-offer spec does', () => {
    const error = new SimulatedServiceUnavailableError('Core banking', 'outage', REVIEW_MESSAGES.noOfferPrepared);

    expect(error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(error.unavailableCause).toBe('outage');
    expect(error.detail).toBe('Core banking (simulated) is unavailable (outage). No offer was prepared. Try again shortly.');
  });

  it('words an e-signature timeout with the cause and what was left undone', () => {
    const error = new SimulatedServiceUnavailableError('E-signature', 'timeout', REVIEW_MESSAGES.nothingRecorded);

    expect(error.detail).toBe('E-signature (simulated) is unavailable (timeout). Nothing was recorded. Try again shortly.');
  });
});

describe('RecheckServiceUnavailableError (decision-recheck: "Bureau still in outage")', () => {
  it('keeps the dependency code and says nothing was changed', () => {
    const error = new RecheckServiceUnavailableError('Credit bureau', 'outage');

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('DEPENDENCY_UNAVAILABLE');
    expect(error.unavailableCause).toBe('outage');
    expect(error.detail).toBe(
      'Credit bureau (simulated) is still unavailable (outage). Nothing was changed. Try again when it is back.',
    );
  });

  it('names the timeout cause', () => {
    expect(new RecheckServiceUnavailableError('KYC/AML', 'timeout').detail).toBe(
      'KYC/AML (simulated) is still unavailable (timeout). Nothing was changed. Try again when it is back.',
    );
  });
});

describe('RecheckNotAvailableError (decision-recheck: "Case not referred")', () => {
  it('carries its own code and the spec wording', () => {
    const error = new RecheckNotAvailableError();

    expect(error).toBeInstanceOf(DomainError);
    expect(error.code).toBe('RECHECK_NOT_AVAILABLE');
    expect(error.name).toBe('RecheckNotAvailableError');
    expect(error.detail).toBe(
      'A re-check is only for a referred case whose decision recorded this simulated service as unavailable.',
    );
  });
});

describe('offer difference wording', () => {
  it('words a lower recommended amount as the loan-offer spec does', () => {
    expect(REVIEW_MESSAGES.offerLowerThanRequested('280000.00', '300000.00')).toBe(
      'Offer ₱280,000.00 is lower than the ₱300,000.00 requested: the recommended amount supported by verified income.',
    );
  });

  it('words an approved counter-offer as the loan-offer spec does', () => {
    expect(REVIEW_MESSAGES.offerIsCounterOffer('200000.00', 24)).toBe(
      'Offer differs from the request (₱200,000.00 over 24 months): approved as a counter-offer.',
    );
  });
});

describe('booking refusals', () => {
  it('words a self-check refusal as the loan-booking spec does', () => {
    const error = new SelfCheckNotAllowedError();

    expect(error.code).toBe('SELF_CHECK_NOT_ALLOWED');
    expect(error.detail).toBe('You prepared this booking; a different user must check it.');
  });

  it.each(['rejected', 'mismatch'] as const)('carries the code and the blocking cause %s when a retry is refused', (cause) => {
    const error = new RetryNotAvailableError(cause);

    expect(error.code).toBe('RETRY_NOT_AVAILABLE');
    expect(error.blockingCause).toBe(cause);
  });
});

describe('booking refusals as the problem response carries them (loan-booking and loan-disbursement specs)', () => {
  it.each([
    ['SelfCheckNotAllowedError', new SelfCheckNotAllowedError()],
    ['RetryNotAvailableError', new RetryNotAvailableError('mismatch')],
  ])('%s is a DomainError carrying its class name', (name, error) => {
    expect(error).toBeInstanceOf(DomainError);
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe(name);
  });

  it.each([
    ['rejected', 'mismatch'],
    ['mismatch', 'rejected'],
  ] as const)('names only the cause %s, never %s, in a refused retry detail', (cause, other) => {
    const detail = new RetryNotAvailableError(cause).detail;

    expect(detail).toContain(`"${cause}"`);
    expect(detail).not.toContain(other);
    expect(detail.endsWith('Retrying will not help. Escalate this case.')).toBe(true);
  });

  it('does not offer a retry as the way forward in a refused retry detail', () => {
    expect(new RetryNotAvailableError('rejected').detail).not.toMatch(/try again/i);
  });
});
