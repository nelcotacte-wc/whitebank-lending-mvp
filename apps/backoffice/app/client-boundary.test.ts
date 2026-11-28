// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Next.js refuses to let a server component CALL a non-component export of a 'use client' module: the page crashes at
// render ("Attempted to call showsDisbursementPanel() from the server but showsDisbursementPanel is on the client").
// jsdom renders everything in one process and never sees that boundary, so this test reads the source instead: a module
// with no 'use client' directive may import from a 'use client' module only its React components (PascalCase) and
// types. Pure helpers the server needs belong in a module without the directive (booking-text.ts, offer-text.ts).

const APP_DIR = dirname(fileURLToPath(import.meta.url));
const UI_SRC = resolve(APP_DIR, '../../../packages/ui/src');
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;

export function isClientModule(source: string): boolean {
  return /^\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\s*)*['"]use client['"]/.test(source);
}

/** The value (not type-only) names a module imports from a relative path, as `[name, path]` pairs. */
export function relativeValueImports(source: string): readonly (readonly [string, string])[] {
  const found: [string, string][] = [];
  for (const match of source.matchAll(/^import\s+(?!type\b)([^;]*?)\s+from\s+['"](\.[^'"]*)['"]/gm)) {
    const [, clause = '', path = ''] = match;
    const braces = /\{([^}]*)\}/.exec(clause);
    const defaultName = clause.replace(/\{[^}]*\}/, '').replace(/,/g, '').trim();
    if (defaultName !== '' && !defaultName.startsWith('*')) {
      found.push([defaultName, path]);
    }
    for (const specifier of (braces?.[1] ?? '').split(',')) {
      const trimmed = specifier.trim();
      if (trimmed !== '' && !trimmed.startsWith('type ')) {
        found.push([trimmed.split(/\s+as\s+/)[0] ?? trimmed, path]);
      }
    }
  }
  return found;
}

/** The names a module exports as values (types and interfaces are erased and may cross the boundary). */
export function valueExports(source: string): readonly string[] {
  return [...source.matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|var|class|enum)\s+(\w+)/gm)].map((match) => match[1] ?? '');
}

function sourceFiles(dir: string): readonly string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (entry === 'node_modules' || entry === '.next' || entry === 'test-support') {
      return [];
    }
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return SOURCE_FILE.test(entry) && !TEST_FILE.test(entry) ? [path] : [];
  });
}

function resolveModule(files: ReadonlyMap<string, string>, from: string, specifier: string): string | null {
  const base = resolve(dirname(from), specifier);
  const candidates = [base, `${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')];
  return candidates.find((candidate) => files.has(candidate)) ?? null;
}

/** Each place a server module imports a non-component value from a 'use client' module. */
export function serverBoundaryViolations(files: ReadonlyMap<string, string>): readonly string[] {
  const violations: string[] = [];
  for (const [file, source] of files) {
    if (isClientModule(source)) {
      continue;
    }
    for (const [name, specifier] of relativeValueImports(source)) {
      const target = resolveModule(files, file, specifier);
      const targetSource = target === null ? undefined : files.get(target);
      if (targetSource !== undefined && isClientModule(targetSource) && !COMPONENT_NAME.test(name)) {
        violations.push(`${file} imports "${name}" from the 'use client' module ${target}`);
      }
    }
  }
  return violations;
}

function read(paths: readonly string[]): ReadonlyMap<string, string> {
  return new Map(paths.map((path) => [path, readFileSync(path, 'utf8')]));
}

describe("the 'use client' boundary", () => {
  it('has no server module importing a non-component value from a client module', () => {
    const files = read(sourceFiles(APP_DIR));
    expect([...files.values()].some(isClientModule)).toBe(true);
    expect(serverBoundaryViolations(files)).toEqual([]);
  });

  it('keeps showsDisbursementPanel, which the server-rendered case page calls, out of the client panel', () => {
    const casePage = readFileSync(join(APP_DIR, '(console)/cases/[id]/case-detail-view.tsx'), 'utf8');
    const panel = readFileSync(join(APP_DIR, '(console)/cases/[id]/disbursement-panel.tsx'), 'utf8');
    expect(isClientModule(casePage)).toBe(false);
    expect(isClientModule(panel)).toBe(true);
    expect(valueExports(panel)).toEqual(['DisbursementPanel']);
  });

  it('exports only components from the shared UI package modules marked as client', () => {
    const files = [...read(sourceFiles(UI_SRC))].filter(([, source]) => isClientModule(source));
    expect(files.length).toBeGreaterThan(0);
    const helpers = files.flatMap(([file, source]) => valueExports(source).filter((name) => !COMPONENT_NAME.test(name)).map((name) => `${file}: ${name}`));
    expect(helpers).toEqual([]);
  });

  describe('the check itself', () => {
    const CLIENT = "'use client';\nexport function showsPanel() { return true; }\nexport function Panel() { return null; }\n";

    it('flags a server module calling a helper exported by a client module', () => {
      const files = new Map([
        [resolve('/x/view.tsx'), "import { Panel, showsPanel } from './panel';\n"],
        [resolve('/x/panel.tsx'), CLIENT],
      ]);
      expect(serverBoundaryViolations(files)).toEqual([expect.stringContaining('"showsPanel"')]);
    });

    it('allows components, types and imports between client modules', () => {
      const files = new Map([
        [resolve('/x/view.tsx'), "import { Panel, type PanelProps } from './panel';\nimport type { showsPanel } from './panel';\n"],
        [resolve('/x/other.tsx'), "'use client';\nimport { showsPanel } from './panel';\n"],
        [resolve('/x/panel.tsx'), CLIENT],
      ]);
      expect(serverBoundaryViolations(files)).toEqual([]);
    });
  });
});
