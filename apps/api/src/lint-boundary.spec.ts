import { execFile } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';

// G-16 regression test: lending code may not import the simulated core's internals.
// It lints in-memory probes against the repo's own ESLint config, so a later edit
// that drops the rule fails here instead of passing silently.
//
// Jest runs this file as CommonJS and cannot dynamic-import the ESM eslint.config.mjs,
// so ESLint's Node API runs in a plain Node child process (the test itself is unchanged
// by that: same config, same lintText call, nothing written to disk).
const run = promisify(execFile);
const repoRoot = path.resolve(__dirname, '../../..');

function probeFor(specifier: string): string {
  return [`import { Internal } from '${specifier}';`, 'export const probe = Internal;', ''].join('\n');
}

const lintScript = `
const { ESLint } = require('eslint');
const [source, filePath] = process.argv.slice(1);
// The probes are not on disk, so the type-aware parser needs them as default-project files.
const overrideConfig = {
  files: ['**/*.ts'],
  languageOptions: {
    parserOptions: {
      projectService: { allowDefaultProject: ['apps/api/src/*/boundary-probe.ts'] },
      tsconfigRootDir: process.cwd(),
    },
  },
};
new ESLint({ cwd: process.cwd(), overrideConfig })
  .lintText(source, { filePath })
  .then(([result]) => process.stdout.write(JSON.stringify(result.messages)))
  .catch((error) => { console.error(error); process.exit(1); });
`;

interface LintMessage {
  fatal?: boolean;
  ruleId: string | null;
  message: string;
}

async function boundaryErrors(filePath: string, specifier: string): Promise<string[]> {
  const { stdout } = await run(process.execPath, ['-e', lintScript, probeFor(specifier), path.join(repoRoot, filePath)], {
    cwd: repoRoot,
    maxBuffer: 10 * 1024 * 1024,
  });
  const messages = JSON.parse(stdout) as LintMessage[];
  // A parse failure would hide the rule, so it must not pass as "no boundary error".
  expect(messages.filter((message) => message.fatal)).toEqual([]);
  return messages.filter((message) => message.ruleId === 'no-restricted-imports').map((message) => message.message);
}

describe('simulated core import boundary (G-16)', () => {
  it.each([
    ['core-sim', '../adapters/core-sim/processed-key.entity'],
    ['core-banking', '../adapters/core-banking/loan-account.entity'],
    ['disbursement', '../adapters/disbursement/disbursement.entity'],
  ])('rejects a %s internal import from lending code', async (_adapter, specifier) => {
    const errors = await boundaryErrors('apps/api/src/applications/boundary-probe.ts', specifier);
    expect(errors).toHaveLength(1);
  });

  it.each([
    ['core-sim', '../adapters/core-sim/processed-key.entity'],
    ['core-banking', '../adapters/core-banking/loan-account.entity'],
    ['disbursement', '../adapters/disbursement/disbursement.entity'],
  ])('allows the same %s import inside the adapters', async (_adapter, specifier) => {
    const errors = await boundaryErrors('apps/api/src/adapters/boundary-probe.ts', specifier);
    expect(errors).toEqual([]);
  });
});
