import { createHash } from 'node:crypto';
import { type CustomDomain, liveHost, slugOfHost } from './domains.ts';
import { branchHost, containerName, deploymentHost, productionHost, publicUrl } from './naming.ts';
import { PREVIEW_CHECK_PATH, UNLOCK_PATH } from './previews.ts';
import { wantedDeployments, type DeploymentRef } from './rules.ts';
import { VISIT_PATH, VISIT_SCRIPT_PATH } from './visits.ts';

export const APP_PORT = 3000;

export interface RoutedProject {
  slug: string;
  productionBranch: string;
  productionDeploymentId: string | null;
  storage?: readonly string[];
  domains?: readonly CustomDomain[];
  /** Whether the previews ask for a password. Only its presence counts here. */
  previewPassword?: string | null;
  deployments: readonly DeploymentRef[];
}

export interface RouteFile {
  /** Changes whenever any route changes. */
  revision: string;
  /** A request for this host gets HTTP 418 from Traefik once this exact file is in use. */
  probeHost: string;
  content: string;
}

/** Every public hostname and the deployment behind it. If two ever collide, a project's own name wins, then a domain. */
export function hostnames(projects: readonly RoutedProject[], domain: string) {
  const hosts = new Map<string, { deploymentId: string; production: boolean; lockedBy?: string; paused?: true }>();
  const paused = new Set(projects.flatMap((p) => p.deployments.filter((d) => d.pausedAt).map((d) => d.id)));
  const add = (host: string, deploymentId: string, production: boolean, lockedBy?: string) => {
    if (!hosts.has(host)) hosts.set(host, { deploymentId, production, lockedBy, ...(paused.has(deploymentId) ? { paused: true } : {}) });
  };
  const live = projects.map((p) => ({ ...p, wanted: wantedDeployments(p.deployments, p.productionDeploymentId, !!p.storage?.length) }));
  const running = live.filter((p) => p.wanted.some((d) => d.id === p.productionDeploymentId));
  for (const p of running) add(productionHost(p.slug, domain), p.productionDeploymentId!, true);
  for (const p of running) for (const { host } of p.domains ?? []) add(host, p.productionDeploymentId!, true);
  for (const p of live) {
    const newest = new Map<string, DeploymentRef>();
    const lockedBy = p.previewPassword ? p.slug : undefined;
    for (const d of p.wanted) {
      add(deploymentHost(p.slug, d.id, domain), d.id, false, lockedBy);
      newest.set(d.branch, d); // `wanted` is sorted oldest first
    }
    for (const [branch, d] of newest) add(branchHost(p.slug, branch, domain), d.id, false, lockedBy);
  }
  return hosts;
}

export interface RouteOptions {
  /** Apps are served at names under this domain. */
  domain: string;
  dashboard: { host: string; url: string };
  /** The public address of the dashboard. Apps have the same protocol and port. */
  dashboardUrl: string;
  /** Traefik's public entry point: "web", or "websecure" on a server with certificates. */
  entryPoint: string;
  /** A secret name that Traefik's own counters are served at, for the worker only. */
  metricsHost: string;
  /** What this Levi answers at DOMAIN_CHECK_PATH, so that a domain which leads to another server is noticed. */
  domainToken: string;
}

export const DOMAIN_CHECK_PATH = '/.well-known/levi-domain';
export const DOMAIN_CHECK_HEADER = 'X-Levi-Domain';

/** The proxy asks the dashboard here before it sends someone to a paused app. The answer comes once the app runs. */
export const WAKE_PATH = '/api/wake';

/** Different names never get the same key: a label cannot start or end with a dash. */
const routerKey = (host: string) => host.replaceAll('-', '--').replaceAll('.', '-');

/** Only reachable inside Docker's networks. It tells the worker which routes are in use. */
const PROBE_ENTRY_POINT = 'probe';

/** Where the worker asks whether a live app is well. Its answers have this header, unlike those for an unknown name. */
export const healthHost = (deploymentId: string) => `health-${deploymentId}.levi.invalid`;
export const HEALTH_HEADER = 'X-Levi-Health';
/** Where the worker opens the addresses of jobs. The app sees its public address, as if a visitor had come. */
export const jobHost = (deploymentId: string) => `job-${deploymentId}.levi.invalid`;

/** Traefik's dynamic configuration. JSON is valid YAML, so the file provider reads it directly. */
export function renderRoutes(
  projects: readonly RoutedProject[],
  { domain, dashboard, dashboardUrl, entryPoint, metricsHost, domainToken }: RouteOptions,
): RouteFile {
  const routers: Record<string, unknown> = {
    // A high priority, so no app can ever take the dashboard's address.
    'levi-dashboard': {
      // Only the proxy itself asks these two, and not through this route. They would tell strangers which projects exist.
      rule: `Host(\`${dashboard.host}\`) && !PathPrefix(\`${PREVIEW_CHECK_PATH}\`) && !PathPrefix(\`${WAKE_PATH}\`)`,
      entryPoints: [entryPoint],
      service: 'levi-dashboard',
      priority: 10_000,
    },
    // At the address of every app, so that a browser sees it as a part of the app. Only these paths lead there.
    'levi-visits': {
      rule: `Path(\`${VISIT_SCRIPT_PATH}\`) || Path(\`${VISIT_PATH}\`) || Path(\`${UNLOCK_PATH}\`)`,
      entryPoints: [entryPoint],
      service: 'levi-dashboard',
      priority: 9_500,
    },
    'levi-metrics': { rule: `Host(\`${metricsHost}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: 'prometheus@internal' },
  };
  const services: Record<string, unknown> = {
    'levi-dashboard': { loadBalancer: { servers: [{ url: dashboard.url }] } },
  };
  const domains = new Map(projects.flatMap((p) => p.domains ?? []).map((d) => [d.host, d]));
  /** The wildcard certificate does not cover a domain elsewhere, so it gets its own once it leads here. */
  const certificate = (host: string) => {
    const custom = domains.get(host);
    if (!custom || entryPoint !== 'websecure' || slugOfHost(host, domain)) return {};
    return { tls: custom.connectedAt ? { certResolver: 'domains' } : {} };
  };
  for (const host of [...domains.keys()].sort()) {
    routers[`check-${routerKey(host)}`] = {
      rule: `Host(\`${host}\`) && Path(\`${DOMAIN_CHECK_PATH}\`)`,
      entryPoints: [entryPoint],
      service: 'noop@internal',
      middlewares: ['domain-check'],
      priority: 9_000,
      ...certificate(host),
    };
  }
  const middlewares: Record<string, unknown> = {
    health: { headers: { customResponseHeaders: { [HEALTH_HEADER]: '1' } } },
    noindex: { headers: { customResponseHeaders: { 'X-Robots-Tag': 'noindex' } } },
    // Otherwise Cloudflare would keep files of a locked preview, and give them to everyone.
    uncached: { headers: { customResponseHeaders: { 'CDN-Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store' } } },
    'domain-check': { headers: { customResponseHeaders: { [DOMAIN_CHECK_HEADER]: domainToken } } },
  };
  const hosts = hostnames(projects, domain);
  for (const [host, { deploymentId, production, lockedBy, paused }] of [...hosts].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const service = `app-${deploymentId}`;
    if (lockedBy) {
      // Without an answer from the dashboard, nobody gets in.
      middlewares[`password-${lockedBy}`] = {
        forwardAuth: {
          address: `${dashboard.url}${PREVIEW_CHECK_PATH}?project=${lockedBy}`,
          trustForwardHeader: false,
          authRequestHeaders: ['Cookie'],
        },
      };
    }
    if (paused) {
      middlewares[`wake-${deploymentId}`] = {
        forwardAuth: { address: `${dashboard.url}${WAKE_PATH}?deployment=${deploymentId}`, trustForwardHeader: false, authRequestHeaders: ['Accept'] },
      };
    }
    // The password comes first, so that strangers cannot start a locked preview.
    const steps = [...(production ? [] : ['noindex']), ...(lockedBy ? ['uncached', `password-${lockedBy}`] : []), ...(paused ? [`wake-${deploymentId}`] : [])];
    routers[`host-${routerKey(host)}`] = {
      rule: `Host(\`${host}\`)`,
      entryPoints: [entryPoint],
      service,
      ...(steps.length ? { middlewares: steps } : {}),
      ...certificate(host),
    };
    services[service] = {
      loadBalancer: { servers: [{ url: `http://${containerName(deploymentId)}:${APP_PORT}` }] },
    };
  }
  // No connection of these stays open afterwards, because that would look as if someone used the app.
  const serversTransports = { once: { maxIdleConnsPerHost: -1 } };
  // Services of their own, so that these questions and jobs do not count as requests of visitors.
  for (const p of projects) {
    const deploymentId = hosts.get(productionHost(p.slug, domain))?.deploymentId;
    if (!deploymentId) continue;
    const name = `health-${deploymentId}`;
    routers[name] = { rule: `Host(\`${healthHost(deploymentId)}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: name, middlewares: ['health'] };
    services[name] = {
      loadBalancer: { servers: [{ url: `http://${containerName(deploymentId)}:${APP_PORT}` }], passHostHeader: false, serversTransport: 'once' },
    };
    const job = `job-${deploymentId}`;
    const { host, protocol } = new URL(publicUrl(dashboardUrl, liveHost(p.slug, domain, p.domains)));
    routers[job] = { rule: `Host(\`${jobHost(deploymentId)}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: job, middlewares: ['health', job] };
    services[job] = { loadBalancer: { servers: [{ url: `http://${containerName(deploymentId)}:${APP_PORT}` }] } };
    middlewares[job] = { headers: { customRequestHeaders: { Host: host, 'X-Forwarded-Host': host, 'X-Forwarded-Proto': protocol.slice(0, -1) } } };
  }
  const revision = createHash('sha256').update(JSON.stringify([routers, services, middlewares])).digest('hex').slice(0, 16);
  const probeHost = `rev-${revision}.levi.invalid`;
  routers['levi-revision'] = { rule: `Host(\`${probeHost}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: 'noop@internal' };
  return { revision, probeHost, content: `${JSON.stringify({ http: { routers, services, middlewares, serversTransports } }, null, 2)}\n` };
}
