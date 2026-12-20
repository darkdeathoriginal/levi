import { parseMasterKey } from '@levi/core';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const infra = (file: string) => fileURLToPath(new URL(`../../../infra/${file}`, import.meta.url));

/** The same settings as the local stack, read from infra/. */
export function localStack() {
  if (!existsSync(infra('.env'))) throw new Error('Run "pnpm stack:up" first');
  const env = { ...parseEnv(readFileSync(infra('.env'), 'utf8')), ...process.env };
  const domain = env.LEVI_APPS_DOMAIN ?? 'localhost';
  const port = Number(env.LEVI_HTTP_PORT ?? 8080);
  return {
    databaseUrl: `postgres://levi:${env.POSTGRES_PASSWORD}@127.0.0.1:${env.LEVI_DB_PORT ?? 5544}/levi`,
    key: parseMasterKey(readFileSync(infra('secrets/master.key'), 'utf8')),
    domain,
    port,
    dashboardUrl: env.LEVI_DASHBOARD_URL ?? `http://levi.localhost:${port}`,
  };
}

export type Stack = ReturnType<typeof localStack>;
