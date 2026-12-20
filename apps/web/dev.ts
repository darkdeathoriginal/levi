// Runs the dashboard with hot reload against the local stack: pnpm dev:web
import { localStack } from '@levi/cli';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const stack = localStack();
const port = '3100';
spawn(process.execPath, [createRequire(import.meta.url).resolve('next/dist/bin/next'), 'dev', '--port', port], {
  cwd: import.meta.dirname,
  stdio: 'inherit',
  env: {
    ...process.env,
    LEVI_DATABASE_URL: stack.databaseUrl,
    LEVI_MASTER_KEY_FILE: fileURLToPath(new URL('../../infra/secrets/master.key', import.meta.url)),
    LEVI_DASHBOARD_URL: `http://localhost:${port}`,
    LEVI_APPS_DOMAIN: stack.domain,
    LEVI_APPS_PORT: String(stack.port),
    LEVI_ALLOW_FILE_REPOS: '1',
  },
}).on('exit', (code) => process.exit(code ?? 1));
