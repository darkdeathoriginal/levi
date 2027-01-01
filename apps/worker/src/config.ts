import { parseMasterKey } from '@levi/core';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

function number(name: string, fallback: number): number {
  const value = Number(process.env[name] || fallback);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} must be a whole number above 0`);
  return value;
}

function addresses(name: string, fallback: string): string {
  const value = process.env[name] || fallback;
  if (!/^(10\.\d{1,3}|172\.(1[6-9]|2\d|3[01])|192\.168)$/.test(value)) throw new Error(`${name} must be the first two numbers of private addresses, such as 10.213`);
  return value;
}

export function loadConfig() {
  const masterKey = parseMasterKey(readFileSync(required('LEVI_MASTER_KEY_FILE'), 'utf8'));
  const derived = (use: string) => createHmac('sha256', masterKey).update(use).digest('hex').slice(0, 40);
  return {
    databaseUrl: required('LEVI_DATABASE_URL'),
    masterKey,
    logsUrl: required('LEVI_LOGS_URL'),
    metricsUrl: required('LEVI_METRICS_URL'),
    // Apps can reach Traefik, so the name has to be one they cannot guess.
    metricsHost: `${derived('traefik metrics')}.levi.invalid`,
    /** Not a secret. It only differs between two installations of Levi. */
    domainToken: derived('domain check'),
    /** Apps are served at <name>.<domain>. */
    domain: required('LEVI_APPS_DOMAIN'),
    dashboardUrl: new URL(required('LEVI_DASHBOARD_URL')).origin,
    githubUrl: process.env.LEVI_GITHUB_URL || 'https://github.com',
    githubApiUrl: process.env.LEVI_GITHUB_API_URL || 'https://api.github.com',
    webhookUrl: process.env.LEVI_WEBHOOK_URL || undefined,
    dashboard: { host: new URL(required('LEVI_DASHBOARD_URL')).hostname, url: required('LEVI_DASHBOARD_UPSTREAM') },
    entryPoint: process.env.LEVI_ENTRY_POINT || 'web',
    routesDir: required('LEVI_ROUTES_DIR'),
    workDir: required('LEVI_WORK_DIR'),
    proxyUrl: new URL(required('LEVI_PROXY_URL')),
    /** Each app gets a network of its own with addresses that start like this. */
    appsAddresses: addresses('LEVI_APPS_ADDRESSES', '10.213'),
    allowFileRepos: process.env.LEVI_ALLOW_FILE_REPOS === '1',
    buildSlots: number('LEVI_BUILD_SLOTS', 1),
    /** Limit for all builds together: it is set on the one BuildKit container. */
    buildMemoryMb: number('LEVI_BUILD_MEMORY_MB', 4096),
    /** How long the build service stays on after the last build, in case another one follows. */
    builderIdleMs: number('LEVI_BUILDER_IDLE_SECONDS', 300) * 1000,
    buildTimeoutMs: number('LEVI_BUILD_TIMEOUT_SECONDS', 900) * 1000,
    healthTimeoutMs: number('LEVI_HEALTH_TIMEOUT_SECONDS', 60) * 1000,
    /** How long a replaced container keeps running so it can finish its open requests. */
    drainMs: number('LEVI_DRAIN_SECONDS', 10) * 1000,
    /** How long a job may take. */
    jobTimeoutMs: number('LEVI_JOB_TIMEOUT_SECONDS', 600) * 1000,
    /** How long page views are kept. */
    analyticsDays: number('LEVI_ANALYTICS_DAYS', 90),
    /** How long nobody may use an app before it is paused, if its project allows that. */
    pauseAfterMs: number('LEVI_PAUSE_AFTER_SECONDS', 1_800) * 1000,
    keepImages: number('LEVI_KEEP_IMAGES', 5),
    maxAttempts: 3,
    /** Above the first, Levi clears build caches and warns. Above the second, it does not start builds. */
    diskWarnPercent: number('LEVI_DISK_WARN_PERCENT', 85),
    diskStopPercent: number('LEVI_DISK_STOP_PERCENT', 95),
    /** Where backups appear, if the server makes them. Levi warns when the newest is too old. */
    backupDir: process.env.LEVI_BACKUP_DIR || undefined,
    /** Receives alerts as JSON, in a form that Slack and Discord webhooks understand. */
    alertUrl: process.env.LEVI_ALERT_URL || undefined,
    /** The bot that sends alerts, and the chat they go to. */
    telegram:
      process.env.LEVI_TELEGRAM_TOKEN && process.env.LEVI_TELEGRAM_CHAT
        ? {
            api: process.env.LEVI_TELEGRAM_API || 'https://api.telegram.org',
            token: process.env.LEVI_TELEGRAM_TOKEN,
            chat: process.env.LEVI_TELEGRAM_CHAT,
          }
        : undefined,
    /** How long an app has to be down before Levi warns. It looks twice in that time. */
    alertAfterMs: number('LEVI_ALERT_AFTER_SECONDS', 120) * 1000,
  };
}

export type Config = ReturnType<typeof loadConfig>;
