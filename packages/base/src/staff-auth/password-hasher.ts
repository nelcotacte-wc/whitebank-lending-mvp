import { compare, hash } from 'bcryptjs';

/** bcrypt work factor for every stored password (design D4). */
export const PASSWORD_HASH_COST = 12;

/**
 * A fixed bcrypt hash compared against when the email is unknown, so an unknown
 * email takes as long as a wrong password. It matches no password anyone types.
 */
export const DUMMY_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKcEeO5KZ7G8k1M3oUQ6K7nY2j9U0w3o1JZ5a';

export function hashPassword(password: string): Promise<string> {
  return hash(password, PASSWORD_HASH_COST);
}

/** Compares against the stored hash, or the dummy hash when there is no user. */
export function verifyPassword(password: string, storedHash: string | undefined): Promise<boolean> {
  return compare(password, storedHash ?? DUMMY_HASH);
}
