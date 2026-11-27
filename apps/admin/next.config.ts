import path from 'node:path';
import type { NextConfig } from 'next';

/** Console pages may not be framed by any site, and the referrer never leaves the console. */
const HARDENING_HEADERS = [
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'same-origin' },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../../'),
  transpilePackages: ['@whitebank-lending-mvp/ui'],
  poweredByHeader: false,
  headers: () => Promise.resolve([{ source: '/:path*', headers: HARDENING_HEADERS }]),
};

export default nextConfig;
