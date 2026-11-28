export const MAX_REFERENCE_LENGTH = 64;

const REFERENCE_FORMAT = new RegExp(`^[\\x21-\\x7E]{1,${MAX_REFERENCE_LENGTH}}$`);

/**
 * An opaque reference or account number: 1 to 64 visible ASCII characters (no space, control
 * character or non-ASCII character). The length bounds are the same as the database CHECKs on
 * `external_reference` and `borrower_reference`.
 */
export function isReference(value: unknown): value is string {
  return typeof value === 'string' && REFERENCE_FORMAT.test(value);
}
