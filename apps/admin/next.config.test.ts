// @vitest-environment node
import { describe, expect, it } from 'vitest';
import nextConfig from './next.config';

interface HeaderRule {
  readonly source: string;
  readonly headers: readonly { readonly key: string; readonly value: string }[];
}

/**
 * Next.js `source` patterns, reduced to what this test understands: literal paths and a trailing
 * `/:name*` that matches the rest of the path, including nothing. Any other pattern fails loudly.
 */
function sourceMatches(source: string, path: string): boolean {
  const trailing = /\/:[A-Za-z]+\*$/.exec(source);
  const literal = trailing ? source.slice(0, trailing.index) : source;
  if (/[:()*?+{}[\]]/.test(literal)) {
    throw new Error(`next.config headers source "${source}" is not understood by this test`);
  }
  return trailing ? path === literal || path.startsWith(`${literal}/`) || (literal === '' && path.startsWith('/')) : path === literal;
}

async function headersFor(path: string): Promise<Map<string, string[]>> {
  const rules = (await nextConfig.headers?.()) as readonly HeaderRule[];
  const collected = new Map<string, string[]>();
  for (const rule of rules) {
    if (!sourceMatches(rule.source, path)) {
      continue;
    }
    for (const { key, value } of rule.headers) {
      const name = key.toLowerCase();
      collected.set(name, [...(collected.get(name) ?? []), value]);
    }
  }
  return collected;
}

describe('Console pages cannot be framed (role-access)', () => {
  it.each(['/', '/sign-in', '/sign-in/', '/session/end', '/cases', '/cases/123/documents', '/a/b/c/d/e'])(
    'sends frame-ancestors \'none\' and X-Frame-Options: DENY for %s',
    async (path) => {
      const headers = await headersFor(path);

      expect(headers.get('content-security-policy')).toEqual(["frame-ancestors 'none'"]);
      expect(headers.get('x-frame-options')).toEqual(['DENY']);
    },
  );

  it('sets each of the two headers exactly once, so no later rule can weaken them', async () => {
    const headers = await headersFor('/sign-in');

    expect(headers.get('content-security-policy')).toHaveLength(1);
    expect(headers.get('x-frame-options')).toHaveLength(1);
  });

  it('does not allow any site to frame the pages: no "self" and no host in frame-ancestors', async () => {
    const [policy] = (await headersFor('/')).get('content-security-policy') ?? [];

    expect(policy).toMatch(/frame-ancestors 'none'/);
    expect(policy).not.toMatch(/frame-ancestors[^;]*('self'|https?:|\*)/);
  });

  it('keeps the referrer on this console', async () => {
    expect((await headersFor('/sign-in')).get('referrer-policy')).toEqual(['same-origin']);
  });
});

describe('Responses do not name the server software (role-access, console part)', () => {
  it('turns the X-Powered-By header off', () => {
    expect(nextConfig.poweredByHeader).toBe(false);
  });

  it('does not add an X-Powered-By or Server header by hand', async () => {
    const headers = await headersFor('/');

    expect(headers.has('x-powered-by')).toBe(false);
    expect(headers.has('server')).toBe(false);
  });
});
