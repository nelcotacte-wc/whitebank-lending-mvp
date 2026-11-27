/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  // bcrypt-heavy database tests are slow when turbo runs the base and api suites in parallel.
  testTimeout: 30000,
  roots: ['<rootDir>/src'],
  testRegex: '.*\\.spec\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  globalSetup: '<rootDir>/src/testing/global-setup.ts',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
};
