import { getRounds } from 'bcryptjs';
import { DUMMY_HASH, hashPassword, PASSWORD_HASH_COST, verifyPassword } from './password-hasher';

describe('password hasher', () => {
  it('hashes with cost 12 and never returns the password', async () => {
    const stored = await hashPassword('WhiteBank-Demo-2026');

    expect(stored).not.toContain('WhiteBank-Demo-2026');
    expect(getRounds(stored)).toBe(PASSWORD_HASH_COST);
    await expect(verifyPassword('WhiteBank-Demo-2026', stored)).resolves.toBe(true);
    await expect(verifyPassword('wrong', stored)).resolves.toBe(false);
  });

  it('uses a dummy hash with the same cost as real hashes, so an unknown email takes as long', () => {
    expect(DUMMY_HASH).toHaveLength(60);
    expect(getRounds(DUMMY_HASH)).toBe(PASSWORD_HASH_COST);
    expect(getRounds(DUMMY_HASH)).toBe(12);
  });

  it('compares against the dummy hash when there is no user, and fails', async () => {
    await expect(verifyPassword('WhiteBank-Demo-2026', undefined)).resolves.toBe(false);
  });
});
