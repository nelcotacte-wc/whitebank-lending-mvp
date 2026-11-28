// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// Next.js refuses to let a server component CALL a non-component export of a 'use client' module: the page crashes at
// render ("Attempted to call showsDisbursementPanel() from the server but showsDisbursementPanel is on the client").
// jsdom renders everything in one process and never sees that boundary, so this test reads the source instead: a module
// with no 'use client' directive may import from, or re-export from, a 'use client' module only its React components
// (a PascalCase function, arrow function, forwardRef or memo) and types. A namespace import or `export *` is refused,
// because it can reach every export. Pure helpers the server needs belong in a module without the directive
// (booking-text.ts, offer-text.ts). The scan covers app/ and lib/, and follows the `@/` alias of the tsconfig.

const APP_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(APP_DIR, '..');
const SCANNED_DIRS = [APP_DIR, join(ROOT_DIR, 'lib')];
const UI_SRC = resolve(ROOT_DIR, '../../packages/ui/src');
const SOURCE_FILE = /\.tsx?$/;
const TEST_FILE = /\.test\.tsx?$/;
const COMPONENT_NAME = /^[A-Z][A-Za-z0-9]*[a-z][A-Za-z0-9]*$/;
// Whitespace, line comments and block comments may come before the directive; nothing else may.
const USE_CLIENT_DIRECTIVE = /^(?:\s|\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*['"]use client['"]/;
const FUNCTION_LIKE_VALUE = /^(?:async\b|function\b|\(|(?:React\.)?(?:forwardRef|memo)\b|\w+\s*=>)/;

interface Alias {
  /** The import prefix, for example "@/". */
  readonly prefix: string;
  /** The directory it stands for. */
  readonly dir: string;
}

interface ModuleReference {
  readonly kind: 'named' | 'default' | 'namespace';
  /** The name the target exports (the part before `as`); empty for a namespace. */
  readonly name: string;
  readonly specifier: string;
  readonly via: 'import' | 'export';
}

interface ValueExport {
  readonly name: string;
  readonly isComponent: boolean;
}

/** The `@/*` paths of the app's tsconfig, as prefixes and directories. */
function tsconfigAliases(): readonly Alias[] {
  const config: unknown = JSON.parse(readFileSync(join(ROOT_DIR, 'tsconfig.json'), 'utf8'));
  const paths = (config as { compilerOptions?: { paths?: Record<string, string[]> } }).compilerOptions?.paths ?? {};
  return Object.entries(paths).flatMap(([pattern, targets]) => {
    const [target] = targets;
    return pattern.endsWith('/*') && target?.endsWith('/*')
      ? [{ prefix: pattern.slice(0, -1), dir: resolve(ROOT_DIR, target.slice(0, -1)) }]
      : [];
  });
}

function isClientModule(source: string): boolean {
  return USE_CLIENT_DIRECTIVE.test(source);
}

function isPascalCase(name: string): boolean {
  return COMPONENT_NAME.test(name);
}

function nameOf(specifier: string): string {
  return specifier.trim().split(/\s+as\s+/)[0] ?? '';
}

/** The names inside `{ a, b as c, type D }`, without the type-only ones. */
function bracedValueNames(braces: string): readonly string[] {
  return braces
    .split(',')
    .map((specifier) => specifier.trim())
    .filter((specifier) => specifier !== '' && !specifier.startsWith('type '))
    .map(nameOf);
}

/** What a module takes from, or re-exports from, another module as values: types are erased and may cross the boundary. */
function moduleReferences(source: string): readonly ModuleReference[] {
  const found: ModuleReference[] = [];
  for (const match of source.matchAll(/^import\s+(?!type\b)([^;]*?)\s+from\s+['"]([^'"]+)['"]/gm)) {
    const [, clause = '', specifier = ''] = match;
    const braces = /\{([^}]*)\}/.exec(clause);
    const outsideBraces = clause.replace(/\{[^}]*\}/, '').replace(/,/g, ' ').trim();
    if (outsideBraces.startsWith('*')) {
      found.push({ kind: 'namespace', name: '', specifier, via: 'import' });
    } else if (outsideBraces !== '') {
      found.push({ kind: 'default', name: outsideBraces, specifier, via: 'import' });
    }
    for (const name of bracedValueNames(braces?.[1] ?? '')) {
      found.push({ kind: 'named', name, specifier, via: 'import' });
    }
  }
  for (const match of source.matchAll(/^export\s+(?!type\b)(\*(?:\s+as\s+\w+)?|\{[^}]*\})\s+from\s+['"]([^'"]+)['"]/gm)) {
    const [, clause = '', specifier = ''] = match;
    if (clause.startsWith('*')) {
      found.push({ kind: 'namespace', name: '', specifier, via: 'export' });
    } else {
      for (const name of bracedValueNames(clause.slice(1, -1))) {
        found.push({ kind: 'named', name, specifier, via: 'export' });
      }
    }
  }
  return found;
}

/**
 * The values a module exports, and which of them are React components. Only a PascalCase function, arrow function,
 * `forwardRef` or `memo` is one: a PascalCase `as const` object, class or enum is not, whatever its name looks like.
 * A name the module re-exports is judged by its name alone, since its definition is elsewhere.
 */
function valueExports(source: string): readonly ValueExport[] {
  const found: ValueExport[] = [];
  for (const match of source.matchAll(/^export\s+(?:async\s+)?function\*?\s+(\w+)/gm)) {
    const name = match[1] ?? '';
    found.push({ name, isComponent: isPascalCase(name) });
  }
  for (const match of source.matchAll(/^export\s+(?:abstract\s+class|class|const\s+enum|enum)\s+(\w+)/gm)) {
    found.push({ name: match[1] ?? '', isComponent: false });
  }
  for (const match of source.matchAll(/^export\s+(?:const|let|var)\s+(\w+)(?:\s*:[^=]*)?\s*=\s*([^\n]*)/gm)) {
    const name = match[1] ?? '';
    found.push({ name, isComponent: isPascalCase(name) && FUNCTION_LIKE_VALUE.test(match[2] ?? '') });
  }
  for (const reference of moduleReferences(source)) {
    if (reference.via === 'export' && reference.kind === 'named') {
      found.push({ name: reference.name, isComponent: isPascalCase(reference.name) });
    }
  }
  return found;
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

function resolveModule(files: ReadonlyMap<string, string>, from: string, specifier: string, aliases: readonly Alias[]): string | null {
  const alias = aliases.find(({ prefix }) => specifier.startsWith(prefix));
  let base: string;
  if (alias) {
    base = resolve(alias.dir, specifier.slice(alias.prefix.length));
  } else if (specifier.startsWith('.')) {
    base = resolve(dirname(from), specifier);
  } else {
    return null;
  }
  const candidates = [base, `${base}.tsx`, `${base}.ts`, join(base, 'index.tsx'), join(base, 'index.ts')];
  return candidates.find((candidate) => files.has(candidate)) ?? null;
}

/** Each place a server module takes a non-component value, or a whole namespace, from a 'use client' module. */
function serverBoundaryViolations(files: ReadonlyMap<string, string>, aliases: readonly Alias[]): readonly string[] {
  const violations: string[] = [];
  for (const [file, source] of files) {
    if (isClientModule(source)) {
      continue;
    }
    for (const reference of moduleReferences(source)) {
      const target = resolveModule(files, file, reference.specifier, aliases);
      const targetSource = target === null ? undefined : files.get(target);
      if (target === null || targetSource === undefined || !isClientModule(targetSource)) {
        continue;
      }
      const where = `${file} ${reference.via === 'import' ? 'imports' : 're-exports'}`;
      if (reference.kind === 'namespace') {
        violations.push(`${where} the whole 'use client' module ${target}`);
      } else if (reference.kind === 'default') {
        if (!isPascalCase(reference.name)) {
          violations.push(`${where} "${reference.name}" from the 'use client' module ${target}`);
        }
      } else if (valueExports(targetSource).some(({ name, isComponent }) => name === reference.name && !isComponent)) {
        violations.push(`${where} "${reference.name}" from the 'use client' module ${target}`);
      }
    }
  }
  return violations;
}

function read(paths: readonly string[]): ReadonlyMap<string, string> {
  return new Map(paths.map((path) => [path, readFileSync(path, 'utf8')]));
}

describe("the 'use client' boundary", () => {
  it('has no server module in app/ or lib/ taking a non-component value from a client module', () => {
    const files = read(SCANNED_DIRS.flatMap(sourceFiles));
    expect([...files.values()].some(isClientModule)).toBe(true);
    expect([...files.keys()].some((file) => file.startsWith(join(ROOT_DIR, 'lib')))).toBe(true);
    expect(serverBoundaryViolations(files, tsconfigAliases())).toEqual([]);
  });

  it('reads the @/ alias from the tsconfig', () => {
    expect(tsconfigAliases()).toEqual([{ prefix: '@/', dir: ROOT_DIR }]);
  });

  it('keeps showsDisbursementPanel, which the server-rendered case page calls, out of the client panel', () => {
    const casePage = readFileSync(join(APP_DIR, '(console)/cases/[id]/case-detail-view.tsx'), 'utf8');
    const panel = readFileSync(join(APP_DIR, '(console)/cases/[id]/disbursement-panel.tsx'), 'utf8');
    expect(isClientModule(casePage)).toBe(false);
    expect(isClientModule(panel)).toBe(true);
    expect(valueExports(panel).map(({ name }) => name)).toEqual(['DisbursementPanel']);
  });

  it('exports only components from the shared UI package modules marked as client', () => {
    const files = [...read(sourceFiles(UI_SRC))].filter(([, source]) => isClientModule(source));
    expect(files.length).toBeGreaterThan(0);
    const helpers = files.flatMap(([file, source]) =>
      valueExports(source)
        .filter(({ isComponent }) => !isComponent)
        .map(({ name }) => `${file}: ${name}`),
    );
    expect(helpers).toEqual([]);
  });

  describe('the check itself', () => {
    const CLIENT =
      "'use client';\nexport function showsPanel() { return true; }\nexport function Panel() { return null; }\n";
    const ALIASES: readonly Alias[] = [{ prefix: '@/', dir: resolve('/x') }];

    function filesOf(entries: Readonly<Record<string, string>>): ReadonlyMap<string, string> {
      return new Map(Object.entries(entries).map(([path, source]) => [resolve(path), source]));
    }

    it('flags a server module calling a helper exported by a client module', () => {
      const files = filesOf({ '/x/view.tsx': "import { Panel, showsPanel } from './panel';\n", '/x/panel.tsx': CLIENT });

      expect(serverBoundaryViolations(files, [])).toEqual([expect.stringContaining('"showsPanel"')]);
    });

    it('allows components, types and imports between client modules', () => {
      const files = filesOf({
        '/x/view.tsx': "import { Panel, type PanelProps } from './panel';\nimport type { showsPanel } from './panel';\n",
        '/x/other.tsx': "'use client';\nimport { showsPanel } from './panel';\n",
        '/x/panel.tsx': CLIENT,
      });

      expect(serverBoundaryViolations(files, [])).toEqual([]);
    });

    it('follows an @/ alias import to the client module', () => {
      const files = filesOf({ '/x/app/view.tsx': "import { showsPanel } from '@/lib/panel';\n", '/x/lib/panel.tsx': CLIENT });

      expect(serverBoundaryViolations(files, ALIASES)).toEqual([expect.stringContaining('"showsPanel"')]);
    });

    it('lets an aliased import of a component through', () => {
      const files = filesOf({ '/x/app/view.tsx': "import { Panel } from '@/lib/panel';\n", '/x/lib/panel.tsx': CLIENT });

      expect(serverBoundaryViolations(files, ALIASES)).toEqual([]);
    });

    it('does not follow an alias it was not given', () => {
      const files = filesOf({ '/x/app/view.tsx': "import { showsPanel } from '@/lib/panel';\n", '/x/lib/panel.tsx': CLIENT });

      expect(serverBoundaryViolations(files, [])).toEqual([]);
    });

    it('flags a namespace import of a client module', () => {
      const files = filesOf({ '/x/view.tsx': "import * as panel from './panel';\n", '/x/panel.tsx': CLIENT });

      expect(serverBoundaryViolations(files, [])).toEqual([expect.stringContaining('the whole')]);
    });

    it('flags a named re-export of a helper from a client module', () => {
      const files = filesOf({ '/x/barrel.ts': "export { showsPanel } from './panel';\n", '/x/panel.tsx': CLIENT });

      expect(serverBoundaryViolations(files, [])).toEqual([expect.stringContaining('re-exports "showsPanel"')]);
    });

    it('flags export * and export * as from a client module', () => {
      const files = filesOf({
        '/x/all.ts': "export * from './panel';\n",
        '/x/named.ts': "export * as panel from './panel';\n",
        '/x/panel.tsx': CLIENT,
      });

      expect(serverBoundaryViolations(files, [])).toHaveLength(2);
    });

    it('allows re-exporting a component or a type from a client module', () => {
      const files = filesOf({
        '/x/barrel.ts': "export { Panel } from './panel';\nexport type { PanelProps } from './panel';\nexport { type PanelProps as Props } from './panel';\n",
        '/x/panel.tsx': CLIENT,
      });

      expect(serverBoundaryViolations(files, [])).toEqual([]);
    });

    it.each([
      ['an as const object', "export const Labels = { a: 'A' } as const;\n"],
      ['a class', 'export class Formatter {}\n'],
      ['an enum', "export enum Kind { A = 'a' }\n"],
      ['a PascalCase constant array', "export const Fields = ['a', 'b'] as const;\n"],
      ['a PascalCase string constant', "export const Heading = 'Cases';\n"],
    ])('does not treat %s with a PascalCase name as a component', (_name, helper) => {
      const files = filesOf({ '/x/view.tsx': "import { Labels, Formatter, Kind, Fields, Heading } from './panel';\n", '/x/panel.tsx': `'use client';\n${helper}` });

      expect(serverBoundaryViolations(files, [])).toHaveLength(1);
    });

    it.each([
      ['a function declaration', 'export function Panel() { return null; }\n'],
      ['an arrow function', 'export const Panel = () => null;\n'],
      ['an arrow function whose value starts on the next line', 'export const Panel =\n  (props: object) => null;\n'],
      ['a forwardRef', 'export const Panel = forwardRef(() => null);\n'],
      ['a React.memo', 'export const Panel = React.memo(() => null);\n'],
    ])('treats %s as a component', (_name, component) => {
      const files = filesOf({ '/x/view.tsx': "import { Panel } from './panel';\n", '/x/panel.tsx': `'use client';\n${component}` });

      expect(serverBoundaryViolations(files, [])).toEqual([]);
    });

    it('flags a default import whose local name is not a component name', () => {
      const files = filesOf({ '/x/view.tsx': "import showsPanel from './panel';\n", '/x/panel.tsx': "'use client';\nexport default function showsPanel() {}\n" });

      expect(serverBoundaryViolations(files, [])).toEqual([expect.stringContaining('"showsPanel"')]);
    });

    it.each([
      ['a blank line', "\n'use client';\n"],
      ['blank lines after a line comment', "// A panel.\n\n\n'use client';\n"],
      ['a comment, a blank line and another comment', "// one\n\n/* two */\n\n'use client';\n"],
      ['double quotes', '"use client";\n'],
    ])('reads the directive after %s', (_name, source) => {
      expect(isClientModule(source)).toBe(true);
    });

    it.each([
      ['an import before it', "import { x } from 'y';\n'use client';\n"],
      ['the words in a comment', "// 'use client'\nexport const x = 1;\n"],
      ['no directive', 'export const x = 1;\n'],
    ])('does not read the directive from %s', (_name, source) => {
      expect(isClientModule(source)).toBe(false);
    });

    it('flags a helper imported from a client module whose directive follows blank lines and comments', () => {
      const files = filesOf({
        '/x/view.tsx': "import { showsPanel } from './panel';\n",
        '/x/panel.tsx': `// A panel.\n\n/* More. */\n\n${CLIENT}`,
      });

      expect(serverBoundaryViolations(files, [])).toHaveLength(1);
    });
  });
});
