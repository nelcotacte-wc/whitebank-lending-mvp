// Shared ESLint flat config for every workspace (code standards §13).
import path from 'node:path';
import js from '@eslint/js';
import nextCoreWebVitals from 'eslint-config-next/core-web-vitals';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const nodeWorkspaces = ['apps/api/**/*.ts', 'packages/core/**/*.ts', 'packages/base/**/*.ts', 'packages/contracts/**/*.ts', 'apps/e2e/**/*.ts', 'apps/e2e/**/*.mjs'];
const reactWorkspaces = ['apps/backoffice/**/*.{ts,tsx}', 'apps/admin/**/*.{ts,tsx}', 'apps/web/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'];

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/coverage/**',
      // Playwright output: reports bundle their own JavaScript after a failing run.
      '**/playwright-report/**',
      '**/test-results/**',
      '**/next-env.d.ts',
      '**/*.config.{js,cjs,mjs,ts}',
      '**/jest.config.cjs',
      'openspec/**',
      '.claude/**',
    ],
  },
  {
    files: reactWorkspaces,
    extends: [...nextCoreWebVitals],
    // Absolute, so the Next plugin finds the apps whichever workspace lint runs from.
    settings: { next: { rootDir: ['apps/backoffice', 'apps/admin', 'apps/web'].map((app) => path.join(import.meta.dirname, app)) } },
  },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
      globals: { ...globals.node },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': 'error',
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: 'error',
      'no-console': 'error',
    },
  },
  {
    // Nest resolves constructor parameters from emitted decorator metadata, so
    // classes used only as types in decorated constructors must stay value imports.
    files: nodeWorkspaces,
    languageOptions: {
      parserOptions: { emitDecoratorMetadata: true, experimentalDecorators: true },
    },
  },
  {
    // G-16: lending reaches the simulated core only through the ports in packages/contracts.
    // Outside adapters/, the core-sim, core-banking and disbursement internals are off limits;
    // the core-sim barrel and module file stay importable so AppModule can wire the core.
    files: ['apps/api/src/**/*.ts'],
    ignores: ['apps/api/src/adapters/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '**/adapters/core-sim/**',
                '**/adapters/core-banking/**',
                '**/adapters/disbursement/**',
                '!**/adapters/core-sim/index',
                '!**/adapters/core-sim/simulated-core.module',
              ],
              message:
                'Lending code reaches the simulated core only through the ports in packages/contracts (G-16); import the adapter module file, not its internals.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['**/*.spec.ts', '**/*.e2e-spec.ts', '**/*.test.{ts,tsx}', '**/test/**/*.ts'],
    rules: {
      // supertest bodies and jest matchers are typed as any.
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/unbound-method': 'off',
    },
  },
);
