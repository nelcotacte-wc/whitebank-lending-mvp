import { lookupOwnKey } from './own-key-lookup';

describe('lookupOwnKey', () => {
  const fixtures = { 'SYN-0001': 'found' };

  it('returns the fixture stored under the key', () => {
    expect(lookupOwnKey(fixtures, 'SYN-0001', 'fallback')).toBe('found');
  });

  it('returns the fallback for an unknown key', () => {
    expect(lookupOwnKey(fixtures, 'SYN-9999', 'fallback')).toBe('fallback');
  });

  it.each(['constructor', 'toString', '__proto__'])('returns the fallback for the inherited member "%s"', (key) => {
    expect(lookupOwnKey(fixtures, key, 'fallback')).toBe('fallback');
  });
});
