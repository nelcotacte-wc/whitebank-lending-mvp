import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/** Modules and globals that reach the network. A simulated adapter must use none of them. */
const HTTP_CLIENT_MODULES = [
  'http',
  'https',
  'http2',
  'net',
  'tls',
  'dgram',
  'dns',
  'undici',
  'axios',
  'node-fetch',
  'got',
  'superagent',
  'request',
  'cross-fetch',
  'ky',
  'needle',
  'isomorphic-fetch',
  '@nestjs/axios',
  '@nestjs/microservices',
];

function sourceFiles(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) {
      return sourceFiles(path);
    }
    return path.endsWith('.ts') && !path.endsWith('.spec.ts') ? [path] : [];
  });
}

function importedModules(source: string): string[] {
  const found: string[] = [];
  const pattern = /(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)['"]([^'"]+)['"]/g;
  for (const match of source.matchAll(pattern)) {
    found.push((match[1] ?? '').replace(/^node:/, ''));
  }
  return found;
}

describe('simulated adapters never reach a real provider (simulated-services spec)', () => {
  const files = sourceFiles(__dirname);

  it('finds the adapter files it is meant to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
  });

  it.each(files.map((file) => [file.slice(__dirname.length + 1), file]))('%s imports no HTTP client', (_name, file) => {
    const source = readFileSync(file, 'utf8');

    expect(importedModules(source).filter((module) => HTTP_CLIENT_MODULES.includes(module))).toEqual([]);
    expect(source).not.toMatch(/\bfetch\s*\(/);
    expect(source).not.toMatch(/\bXMLHttpRequest\b|\bWebSocket\b/);
  });

  it('catches an HTTP client import (the check itself works)', () => {
    expect(importedModules(`import axios from 'axios';\nconst h = require("node:https");`)).toEqual(['axios', 'https']);
  });
});
