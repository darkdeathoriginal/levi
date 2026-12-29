import type { NextConfig } from 'next';
import path from 'node:path';

export default {
  output: 'standalone',
  outputFileTracingRoot: path.join(import.meta.dirname, '../..'),
  transpilePackages: ['@levi/auth', '@levi/core', '@levi/db', '@levi/github', '@levi/telemetry'],
  // "pnpm typecheck" covers this app together with the packages.
  typescript: { ignoreBuildErrors: true },
  poweredByHeader: false,
  devIndicators: false,
  // Folders that start with "_" are private to Next, so these addresses need another place in here.
  rewrites: async () => [
    { source: '/_levi/unlock', destination: '/api/previews/unlock' },
    { source: '/_levi/:file', destination: '/api/visits/:file' },
  ],
  headers: async () => [
    {
      source: '/(.*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    },
  ],
} satisfies NextConfig;
