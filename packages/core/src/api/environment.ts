/** Where the API runs. Production turns on the strict checks (secrets, seeding, docs). */
export const Environment = { Development: 'development', Test: 'test', Production: 'production' } as const;
export type Environment = (typeof Environment)[keyof typeof Environment];

export const ENVIRONMENTS: readonly Environment[] = Object.values(Environment);

export function isEnvironment(value: unknown): value is Environment {
  return typeof value === 'string' && (ENVIRONMENTS as readonly string[]).includes(value);
}
