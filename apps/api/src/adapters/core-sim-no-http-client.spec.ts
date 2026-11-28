import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * simulated-core-banking and simulated-disbursement specs, "No route to a real provider":
 * the simulated code uses no HTTP client or network library.
 */

const FORBIDDEN_MODULES = ['http', 'https', 'http2', 'net', 'tls', 'undici', 'axios', 'node-fetch'] as const;
const SCANNED_FOLDERS = ['core-banking', 'disbursement', 'core-sim'] as const;

/** `node:http`, `http`, and sub-paths such as `undici/types`. */
const MODULE_NAMES = FORBIDDEN_MODULES.map((name) => name.replace('-', '\\-')).join('|');
const MODULE_PATTERN = `(?:node:)?(?:${MODULE_NAMES})(?:/[^'"\`]*)?`;
const IMPORT_FROM = new RegExp(`\\bfrom\\s*['"\`]${MODULE_PATTERN}['"\`]`);
const IMPORT_BARE = new RegExp(`\\bimport\\s*['"\`]${MODULE_PATTERN}['"\`]`);
const REQUIRE_OR_DYNAMIC_IMPORT = new RegExp(`\\b(?:require|import)\\s*\\(\\s*['"\`]${MODULE_PATTERN}['"\`]\\s*\\)`);
const FETCH_CALL = /\bfetch\s*\(/;

/** Returns one finding per offending line: "<line number>: <trimmed line>". */
function findNetworkUse(source: string): string[] {
  const findings: string[] = [];
  source.split('\n').forEach((text, index) => {
    if (IMPORT_FROM.test(text) || IMPORT_BARE.test(text) || REQUIRE_OR_DYNAMIC_IMPORT.test(text) || FETCH_CALL.test(text)) {
      findings.push(`${index + 1}: ${text.trim()}`);
    }
  });
  return findings;
}

function typeScriptFilesUnder(folder: string): string[] {
  return readdirSync(folder).flatMap((entry) => {
    const path = join(folder, entry);
    if (statSync(path).isDirectory()) return typeScriptFilesUnder(path);
    return path.endsWith('.ts') ? [path] : [];
  });
}

const ADAPTERS = __dirname;
const FILES = SCANNED_FOLDERS.flatMap((folder) => typeScriptFilesUnder(join(ADAPTERS, folder)));

describe('simulated core and disbursement: No route to a real provider', () => {
  it('scans the core banking, disbursement and core-sim folders, so a pass is not an empty scan', () => {
    const names = FILES.map((file) => relative(ADAPTERS, file));

    expect(names).toEqual(
      expect.arrayContaining([
        'core-banking/simulated-core-banking.adapter.ts',
        'disbursement/simulated-disbursement.adapter.ts',
        'core-sim/simulated-core.module.ts',
      ]),
    );
  });

  it('uses no HTTP client or network library in any file under core-banking, disbursement or core-sim', () => {
    const offenders = FILES.flatMap((file) => findNetworkUse(readFileSync(file, 'utf8')).map((finding) => `${relative(ADAPTERS, file)}:${finding}`));

    expect(offenders).toEqual([]);
  });
});

describe('simulated core and disbursement: the network scan itself', () => {
  it('flags a fetch( call', () => {
    expect(findNetworkUse("const response = await fetch('https://example.test');")).toHaveLength(1);
  });

  it('flags a fetch call written with a space before the bracket and on a global', () => {
    expect(findNetworkUse('await globalThis.fetch (url);')).toHaveLength(1);
  });

  it.each(FORBIDDEN_MODULES)('flags an import of %s, with and without the node: prefix', (name) => {
    expect(findNetworkUse(`import * as client from '${name}';`)).toHaveLength(1);
    expect(findNetworkUse(`import { request } from "node:${name}";`)).toHaveLength(1);
  });

  it.each(['const http = require("http");', "const client = await import('undici');", "import 'axios';", "import x from 'undici/types';"])(
    'flags the other ways to load a network module: %s',
    (line) => {
      expect(findNetworkUse(line)).toHaveLength(1);
    },
  );

  it('reports the line number of each offending line', () => {
    expect(findNetworkUse(['const a = 1;', "import axios from 'axios';", 'const b = 2;', 'fetch(x);'].join('\n'))).toEqual([
      "2: import axios from 'axios';",
      '4: fetch(x);',
    ]);
  });

  it.each(["import { Injectable } from '@nestjs/common';", "import { createHash } from 'node:crypto';", 'refetch(items);', "import { x } from './http-like';"])(
    'does not flag ordinary code: %s',
    (line) => {
      expect(findNetworkUse(line)).toEqual([]);
    },
  );
});
