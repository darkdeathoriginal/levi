import { createHash } from 'node:crypto';
import { branchHost, containerName, deploymentHost, productionHost } from './naming.ts';
import { wantedDeployments, type DeploymentRef } from './rules.ts';

export const APP_PORT = 3000;

export interface RoutedProject {
  slug: string;
  productionBranch: string;
  productionDeploymentId: string | null;
  storage?: readonly string[];
  deployments: readonly DeploymentRef[];
}

export interface RouteFile {
  /** Changes whenever any route changes. */
  revision: string;
  /** A request for this host gets HTTP 418 from Traefik once this exact file is in use. */
  probeHost: string;
  content: string;
}

/** Every public hostname and the deployment behind it. Production names win if two ever collide. */
export function hostnames(projects: readonly RoutedProject[], domain: string) {
  const hosts = new Map<string, { deploymentId: string; production: boolean }>();
  const add = (host: string, deploymentId: string, production: boolean) => {
    if (!hosts.has(host)) hosts.set(host, { deploymentId, production });
  };
  const live = projects.map((p) => ({ ...p, wanted: wantedDeployments(p.deployments, p.productionDeploymentId, !!p.storage?.length) }));
  for (const p of live) {
    if (p.wanted.some((d) => d.id === p.productionDeploymentId)) {
      add(productionHost(p.slug, domain), p.productionDeploymentId!, true);
    }
  }
  for (const p of live) {
    const newest = new Map<string, DeploymentRef>();
    for (const d of p.wanted) {
      add(deploymentHost(p.slug, d.id, domain), d.id, false);
      newest.set(d.branch, d); // `wanted` is sorted oldest first
    }
    for (const [branch, d] of newest) add(branchHost(p.slug, branch, domain), d.id, false);
  }
  return hosts;
}

export interface RouteOptions {
  /** Apps are served at names under this domain. */
  domain: string;
  dashboard: { host: string; url: string };
  /** Traefik's public entry point: "web", or "websecure" on a server with certificates. */
  entryPoint: string;
  /** A secret name that Traefik's own counters are served at, for the worker only. */
  metricsHost: string;
}

/** Only reachable inside Docker's networks. It tells the worker which routes are in use. */
const PROBE_ENTRY_POINT = 'probe';

/** Traefik's dynamic configuration. JSON is valid YAML, so the file provider reads it directly. */
export function renderRoutes(
  projects: readonly RoutedProject[],
  { domain, dashboard, entryPoint, metricsHost }: RouteOptions,
): RouteFile {
  const routers: Record<string, unknown> = {
    // A high priority, so no app can ever take the dashboard's address.
    'levi-dashboard': {
      rule: `Host(\`${dashboard.host}\`)`,
      entryPoints: [entryPoint],
      service: 'levi-dashboard',
      priority: 10_000,
    },
    'levi-metrics': { rule: `Host(\`${metricsHost}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: 'prometheus@internal' },
  };
  const services: Record<string, unknown> = {
    'levi-dashboard': { loadBalancer: { servers: [{ url: dashboard.url }] } },
  };
  for (const [host, { deploymentId, production }] of [...hostnames(projects, domain)].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const service = `app-${deploymentId}`;
    routers[`host-${host.replaceAll('.', '-')}`] = {
      rule: `Host(\`${host}\`)`,
      entryPoints: [entryPoint],
      service,
      ...(production ? {} : { middlewares: ['noindex'] }),
    };
    services[service] = {
      loadBalancer: { servers: [{ url: `http://${containerName(deploymentId)}:${APP_PORT}` }] },
    };
  }
  const revision = createHash('sha256').update(JSON.stringify([routers, services])).digest('hex').slice(0, 16);
  const probeHost = `rev-${revision}.levi.invalid`;
  routers['levi-revision'] = { rule: `Host(\`${probeHost}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: 'noop@internal' };
  const http = {
    routers,
    services,
    middlewares: { noindex: { headers: { customResponseHeaders: { 'X-Robots-Tag': 'noindex' } } } },
  };
  return { revision, probeHost, content: `${JSON.stringify({ http }, null, 2)}\n` };
}
