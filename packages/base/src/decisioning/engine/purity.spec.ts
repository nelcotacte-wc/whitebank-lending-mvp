import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// The engine is pure (design D5, ADR-001 R2): no framework, no persistence, no
// decimal library of its own, no I/O.

const FORBIDDEN_PACKAGES = [
  '@nestjs/',
  'typeorm',
  'decimal.js',
  'pg',
  'axios',
  'node-fetch',
  'undici',
  'class-validator',
  'class-transformer',
  'rxjs',
];
const FORBIDDEN_BUILTINS = ['fs', 'http', 'https', 'net', 'tls', 'dgram', 'dns', 'child_process', 'crypto', 'os', 'path', 'worker_threads'];
// Relative imports may reach the pure definition files only, never an entity, module, repository or barrel.
const FORBIDDEN_RELATIVE = /\.(entity|module|repository|service)$|\/index$|\/$/;

const IMPORT_SPECIFIER = /(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g;

function sourceFiles(): { name: string; text: string }[] {
  return readdirSync(__dirname)
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
    .map((name) => ({ name, text: readFileSync(join(__dirname, name), 'utf8') }));
}

describe('decision engine purity', () => {
  const files = sourceFiles();

  it('finds the engine sources', () => {
    expect(files.map((file) => file.name)).toEqual(expect.arrayContaining(['decide.ts', 'replay.ts', 'types.ts', 'index.ts']));
  });

  it.each(files.map((file) => [file.name, file.text]))('%s imports no forbidden module', (_name, text) => {
    const specifiers = [...text.matchAll(IMPORT_SPECIFIER)].map((match) => match[1] as string);
    const offenders = specifiers.filter((specifier) => {
      if (FORBIDDEN_PACKAGES.some((forbidden) => specifier === forbidden || specifier.startsWith(forbidden.endsWith('/') ? forbidden : `${forbidden}/`))) {
        return true;
      }
      const bare = specifier.replace(/^node:/, '');
      if (FORBIDDEN_BUILTINS.includes(bare) || FORBIDDEN_BUILTINS.some((builtin) => bare.startsWith(`${builtin}/`))) {
        return true;
      }
      return specifier.startsWith('.') && FORBIDDEN_RELATIVE.test(specifier);
    });
    expect(offenders).toEqual([]);
  });

  it('only imports other workspace packages the engine needs', () => {
    const allowed = new Set(['@whitebank-lending-mvp/core', '@whitebank-lending-mvp/contracts']);
    const packages = files.flatMap((file) =>
      [...file.text.matchAll(IMPORT_SPECIFIER)].map((match) => match[1] as string).filter((spec) => spec.startsWith('@whitebank-lending-mvp/')),
    );
    expect(packages.filter((spec) => !allowed.has(spec))).toEqual([]);
  });
});
