import type { GithubAppRecord } from '@levi/db';
import { githubRequest } from './client.ts';

/** Whether GitHub could reach this address. It cannot reach a name that only exists on this computer. */
export function isPublicAddress(address: string): boolean {
  const { hostname } = new URL(address);
  return !/(^|\.)(localhost|local|internal|test|invalid)$|^(127|10|192\.168|172\.(1[6-9]|2\d|3[01]))\.|^\[/.test(hostname) && hostname.includes('.');
}

/** Describes the app, so that creating it on GitHub takes one click instead of a form and copied keys. */
export function appManifest(dashboardUrl: string, name: string, webhookUrl?: string) {
  return {
    name,
    url: dashboardUrl,
    public: false,
    redirect_url: `${dashboardUrl}/github/created`,
    setup_url: `${dashboardUrl}/github`,
    callback_urls: [`${dashboardUrl}/api/auth/callback/github`],
    hook_attributes: {
      // GitHub wants an address and keeps every event, also those it cannot deliver. Levi then fetches them.
      // "invalid" is reserved and never exists, so nothing is sent to a stranger.
      url: webhookUrl ?? (isPublicAddress(dashboardUrl) ? `${dashboardUrl}/api/github/webhook` : 'https://levi.invalid/webhook'),
      active: true,
    },
    default_permissions: { contents: 'read', metadata: 'read', pull_requests: 'write', deployments: 'write', emails: 'read' },
    default_events: ['push', 'pull_request'],
  };
}

/** Trades the code GitHub sends back for the new app's keys. It works once, within an hour. */
export async function redeemManifest(apiUrl: string, serverUrl: string, code: string): Promise<GithubAppRecord> {
  const { data } = await githubRequest(apiUrl, 'POST', `/app-manifests/${encodeURIComponent(code)}/conversions`);
  const app = data as { id: number; slug: string; client_id: string; client_secret: string; pem: string; webhook_secret: string };
  return {
    serverUrl,
    appId: app.id,
    slug: app.slug,
    clientId: app.client_id,
    clientSecret: app.client_secret,
    privateKey: app.pem,
    webhookSecret: app.webhook_secret,
  };
}
