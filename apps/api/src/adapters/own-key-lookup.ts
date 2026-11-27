/**
 * Looks a fixture up by its own key, or returns the fallback. Own keys only:
 * a reference such as "constructor" must not match an Object.prototype member.
 */
export function lookupOwnKey<T>(fixtures: Readonly<Record<string, T>>, key: string, fallback: T): T {
  return Object.hasOwn(fixtures, key) ? (fixtures[key] ?? fallback) : fallback;
}
