import { describe, expect, it } from 'vitest';
import { fieldErrorsFromZod, signInFormSchema } from './sign-in-schema';

describe('signInFormSchema', () => {
  it('accepts an email and a password and trims the email', () => {
    const result = signInFormSchema.safeParse({ email: '  paolo.tan@whitebank.test ', password: 'secret' });
    expect(result.success && result.data).toEqual({ email: 'paolo.tan@whitebank.test', password: 'secret' });
  });

  it('lists a message for each invalid field', () => {
    const result = signInFormSchema.safeParse({ email: 'paolo', password: '' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(fieldErrorsFromZod(result.error)).toEqual([
      { field: 'email', message: 'Enter a valid email address.' },
      { field: 'password', message: 'Enter your password.' },
    ]);
  });

  it('counts the password in bytes, not characters', () => {
    const within = signInFormSchema.safeParse({ email: 'a@b.test', password: 'a'.repeat(72) });
    const tooLong = signInFormSchema.safeParse({ email: 'a@b.test', password: 'é'.repeat(37) });
    expect(within.success).toBe(true);
    expect(tooLong.success).toBe(false);
  });

  it('rejects an email over 254 characters', () => {
    const email = `${'a'.repeat(250)}@b.test`;
    expect(signInFormSchema.safeParse({ email, password: 'x' }).success).toBe(false);
  });
});
