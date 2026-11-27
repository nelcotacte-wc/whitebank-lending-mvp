/** @type {import('jest').Config} */
module.exports = {
  testEnvironment: 'node',
  // e2e hooks re-seed staff with bcrypt cost 12 (ADR-002); slower CI runners need more than the 5 s default.
  testTimeout: 30000,
  roots: ['<rootDir>/src', '<rootDir>/test'],
  testRegex: '.*\\.(spec|e2e-spec)\\.ts$',
  moduleFileExtensions: ['ts', 'js', 'json'],
  globalSetup: '<rootDir>/test/global-setup.ts',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
};
