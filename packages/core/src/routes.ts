import { createHash } from 'node:crypto';
import { type CustomDomain, slugOfHost } from './domains.ts';
import { branchHost, containerName, deploymentHost, productionHost } from './naming.ts';
import { wantedDeployments, type DeploymentRef } from './rules.ts';
import { VISIT_PATH, VISIT_SCRIPT_PATH } from './visits.ts';

export const APP_PORT = 3000;

export interface RoutedProject {
  slug: string;
  productionBranch: string;
  productionDeploymentId: string | null;
  storage?: readonly string[];
  domains?: readonly CustomDomain[];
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
  const hosts = new Map<string, { deploymentId: string; production: boolean }>();
  const add = (host: string, deploymentId: string, production: boolean) => {
    if (!hosts.has(host)) hosts.set(host, { deploymentId, production });
  };
  const live = projects.map((p) => ({ ...p, wanted: wantedDeployments(p.deployments, p.productionDeploymentId, !!p.storage?.length) }));
  const running = live.filter((p) => p.wanted.some((d) => d.id === p.productionDeploymentId));
  for (const p of running) add(productionHost(p.slug, domain), p.productionDeploymentId!, true);
  for (const p of running) for (const { host } of p.domains ?? []) add(host, p.productionDeploymentId!, true);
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
  /** What this Levi answers at DOMAIN_CHECK_PATH, so that a domain which leads to another server is noticed. */
  domainToken: string;
}

export const DOMAIN_CHECK_PATH = '/.well-known/levi-domain';
export const DOMAIN_CHECK_HEADER = 'X-Levi-Domain';

/** Different names never get the same key: a label cannot start or end with a dash. */
const routerKey = (host: string) => host.replaceAll('-', '--').replaceAll('.', '-');

/** Only reachable inside Docker's networks. It tells the worker which routes are in use. */
const PROBE_ENTRY_POINT = 'probe';

/** Where the worker asks whether a live app is well. Its answers have this header, unlike those for an unknown name. */
export const healthHost = (deploymentId: string) => `health-${deploymentId}.levi.invalid`;
export const HEALTH_HEADER = 'X-Levi-Health';

/** Traefik's dynamic configuration. JSON is valid YAML, so the file provider reads it directly. */
export function renderRoutes(
  projects: readonly RoutedProject[],
  { domain, dashboard, entryPoint, metricsHost, domainToken }: RouteOptions,
): RouteFile {
  const routers: Record<string, unknown> = {
    // A high priority, so no app can ever take the dashboard's address.
    'levi-dashboard': {
      rule: `Host(\`${dashboard.host}\`)`,
      entryPoints: [entryPoint],
      service: 'levi-dashboard',
      priority: 10_000,
    },
    // At the address of every app, so that a browser sees it as a part of the app. Only these two paths lead there.
    'levi-visits': {
      rule: `Path(\`${VISIT_SCRIPT_PATH}\`) || Path(\`${VISIT_PATH}\`)`,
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
  const hosts = hostnames(projects, domain);
  for (const [host, { deploymentId, production }] of [...hosts].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const service = `app-${deploymentId}`;
    routers[`host-${routerKey(host)}`] = {
      rule: `Host(\`${host}\`)`,
      entryPoints: [entryPoint],
      service,
      ...(production ? {} : { middlewares: ['noindex'] }),
      ...certificate(host),
    };
    services[service] = {
      loadBalancer: { servers: [{ url: `http://${containerName(deploymentId)}:${APP_PORT}` }] },
    };
  }
  // A service of its own, so that these questions do not count as requests of visitors.
  for (const deploymentId of new Set(projects.flatMap((p) => hosts.get(productionHost(p.slug, domain))?.deploymentId ?? []))) {
    const name = `health-${deploymentId}`;
    routers[name] = { rule: `Host(\`${healthHost(deploymentId)}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: name, middlewares: ['health'] };
    services[name] = {
      loadBalancer: { servers: [{ url: `http://${containerName(deploymentId)}:${APP_PORT}` }], passHostHeader: false },
    };
  }
  const revision = createHash('sha256').update(JSON.stringify([routers, services])).digest('hex').slice(0, 16);
  const probeHost = `rev-${revision}.levi.invalid`;
  routers['levi-revision'] = { rule: `Host(\`${probeHost}\`)`, entryPoints: [PROBE_ENTRY_POINT], service: 'noop@internal' };
  const http = {
    routers,
    services,
    middlewares: {
      health: { headers: { customResponseHeaders: { [HEALTH_HEADER]: '1' } } },
      noindex: { headers: { customResponseHeaders: { 'X-Robots-Tag': 'noindex' } } },
      'domain-check': { headers: { customResponseHeaders: { [DOMAIN_CHECK_HEADER]: domainToken } } },
    },
  };
  return { revision, probeHost, content: `${JSON.stringify({ http }, null, 2)}\n` };
}
