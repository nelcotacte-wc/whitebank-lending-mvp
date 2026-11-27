import { ProblemCode } from '@whitebank-lending-mvp/core/api';
import { describe, expect, it } from 'vitest';
import { isSessionEndReason, sessionEndMessage, sessionEndReasonFor } from './session-end';

describe('sessionEndMessage', () => {
  it.each([
    ['expired', 'Your session expired. Sign in again.'],
    ['ended', 'Your session ended. Sign in again.'],
  ])('shows the fixed message for the known reason "%s"', (reason, message) => {
    expect(sessionEndMessage(reason)).toBe(message);
  });

  it.each([
    ['an unknown word', 'anything-else'],
    ['markup', '<script>alert(1)</script>'],
    ['an inherited object key', 'constructor'],
    ['the prototype key', '__proto__'],
    ['different letter case', 'Expired'],
    ['an empty string', ''],
    ['a missing value', undefined],
    ['a repeated query parameter', ['expired', 'ended']],
    ['a number', 1],
  ])('renders nothing for %s', (_name, reason) => {
    expect(sessionEndMessage(reason)).toBeUndefined();
    expect(isSessionEndReason(reason)).toBe(false);
  });
});

describe('sessionEndReasonFor', () => {
  it('tells the user the session expired for SESSION_EXPIRED', () => {
    expect(sessionEndReasonFor(ProblemCode.SessionExpired)).toBe('expired');
  });

  it.each([ProblemCode.SessionInvalid, ProblemCode.AuthenticationRequired])('says the session ended for %s', (code) => {
    expect(sessionEndReasonFor(code)).toBe('ended');
  });
});
