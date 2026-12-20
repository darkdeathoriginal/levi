import { parseMasterKey, publicUrl } from '@levi/core';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const infra = (file: string) => fileURLToPath(new URL(`../../../infra/${file}`, import.meta.url));

/** The settings of the local stack, read from infra/. */
export function localStack() {
  if (!existsSync(infra('.env'))) throw new Error('Run "pnpm stack:up" first');
  const env = { ...parseEnv(readFileSync(infra('.env'), 'utf8')), ...process.env };
  const port = Number(env.LEVI_HTTP_PORT ?? 8080);
  const dashboardUrl = env.LEVI_DASHBOARD_URL ?? `http://levi.localhost:${port}`;
  return {
    databaseUrl: `postgres://levi:${env.POSTGRES_PASSWORD}@127.0.0.1:${env.LEVI_DB_PORT ?? 5544}/levi`,
    key: parseMasterKey(readFileSync(infra('secrets/master.key'), 'utf8')),
    domain: env.LEVI_APPS_DOMAIN ?? 'localhost',
    port,
    dashboardUrl,
    // The dashboard may run elsewhere during development; the apps are always behind the proxy.
    appUrl: (host: string) => publicUrl(dashboardUrl, host, String(port)),
  };
}

export type Stack = ReturnType<typeof localStack>;

/** On a server the command line runs in a container, which gets its settings like the other services. */
export function currentStack(): Pick<Stack, 'databaseUrl' | 'key' | 'domain' | 'dashboardUrl' | 'appUrl'> {
  const { LEVI_DATABASE_URL: databaseUrl, LEVI_MASTER_KEY_FILE: keyFile, LEVI_APPS_DOMAIN: domain, LEVI_DASHBOARD_URL: dashboardUrl } = process.env;
  if (!databaseUrl || !keyFile || !domain || !dashboardUrl) return localStack();
  return {
    databaseUrl,
    key: parseMasterKey(readFileSync(keyFile, 'utf8')),
    domain,
    dashboardUrl,
    appUrl: (host) => publicUrl(dashboardUrl, host),
  };
}
