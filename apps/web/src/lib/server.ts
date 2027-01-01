import { type Auth, createAuth } from '@levi/auth';
import { type DatabaseQuery, databaseToken, type DatabaseView, parseMasterKey, publicUrl } from '@levi/core';
import { connect, loadGithubApp } from '@levi/db';
import { GithubClient } from '@levi/github';
import { LogStore, MetricStore } from '@levi/telemetry';
import { readFileSync } from 'node:fs';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function create() {
  const { db } = connect(required('LEVI_DATABASE_URL'));
  const masterKey = parseMasterKey(readFileSync(required('LEVI_MASTER_KEY_FILE'), 'utf8'));
  const dashboardUrl = new URL(required('LEVI_DASHBOARD_URL')).origin;
  const domain = required('LEVI_APPS_DOMAIN');
  const githubUrl = process.env.LEVI_GITHUB_URL || 'https://github.com';
  const githubApiUrl = process.env.LEVI_GITHUB_API_URL || 'https://api.github.com';

  /** The connected GitHub App. Read each time, so connecting it needs no restart. */
  const githubApp = () => loadGithubApp(db, masterKey, githubUrl);

  /** An OAuth app from the settings wins; otherwise the connected GitHub App also does sign-in. */
  async function githubLogin() {
    const { GITHUB_CLIENT_ID: clientId, GITHUB_CLIENT_SECRET: clientSecret } = process.env;
    if (clientId && clientSecret) return { clientId, clientSecret };
    const app = githubUrl === 'https://github.com' ? await githubApp() : undefined;
    return app && { clientId: app.clientId, clientSecret: app.clientSecret };
  }

  let current: { clientId: string | undefined; auth: Auth } | undefined;
  async function auth(): Promise<Auth> {
    const github = await githubLogin();
    if (!current || current.clientId !== github?.clientId) {
      current = { clientId: github?.clientId, auth: createAuth({ db, masterKey, baseUrl: dashboardUrl, github }) };
    }
    return current.auth;
  }

  async function githubClient(): Promise<GithubClient | undefined> {
    const app = await githubApp();
    return app && new GithubClient(githubApiUrl, app);
  }

  /** Only the worker can reach the files of apps. */
  async function readDatabase(query: DatabaseQuery): Promise<DatabaseView> {
    const response = await fetch(`${required('LEVI_WORKER_URL')}/database`, {
      method: 'POST',
      headers: { authorization: `Bearer ${databaseToken(masterKey)}`, 'content-type': 'application/json' },
      body: JSON.stringify(query),
      cache: 'no-store',
      signal: AbortSignal.timeout(40_000),
    });
    if (!response.ok) throw new Error(`The worker answered with status ${response.status}`);
    return (await response.json()) as DatabaseView;
  }

  /** Starts a paused app. Returns whether it runs. "forGood" also waits until nothing says "paused" any more. */
  async function wakeApp(deploymentId: string, forGood: boolean, signal: AbortSignal): Promise<boolean> {
    const response = await fetch(`${required('LEVI_WORKER_URL')}/wake`, {
      method: 'POST',
      headers: { authorization: `Bearer ${databaseToken(masterKey)}`, 'content-type': 'application/json' },
      body: JSON.stringify({ deploymentId, forGood }),
      cache: 'no-store',
      signal,
    });
    return response.ok;
  }

  return {
    db,
    readDatabase,
    wakeApp,
    /** How long nobody may use an app before the worker pauses it. */
    pauseMinutes: Math.max(1, Math.round(Number(process.env.LEVI_PAUSE_AFTER_SECONDS || 1_800) / 60)),
    masterKey,
    dashboardUrl,
    githubUrl,
    githubApiUrl,
    webhookUrl: process.env.LEVI_WEBHOOK_URL || undefined,
    githubApp,
    githubClient,
    githubLogin,
    logs: new LogStore(required('LEVI_LOGS_URL')),
    metrics: new MetricStore(required('LEVI_METRICS_URL')),
    auth,
    domain,
    /** Set on a server that is reached through a tunnel: where the tunnel finds Levi. */
    tunnelPort: process.env.LEVI_TUNNEL_PORT || undefined,
    repoOptions: { allowFile: process.env.LEVI_ALLOW_FILE_REPOS === '1', githubUrl, appsDomain: domain },
    /** The public address of an app's hostname. */
    appUrl: (host: string) => publicUrl(dashboardUrl, host, process.env.LEVI_APPS_PORT),
  };
}

const store = globalThis as { leviServer?: ReturnType<typeof create> };

/** Created on first use: "next build" loads this file too, where none of the settings exist. */
export const server = () => (store.leviServer ??= create());
