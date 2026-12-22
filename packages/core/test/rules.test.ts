import { describe, expect, it } from 'vitest';
import {
  branchHost,
  canTransition,
  type DeploymentRef,
  deploymentHost,
  hostnames,
  imagesToKeep,
  isFinished,
  pausesAutoPromote,
  renderRoutes,
  type RoutedProject,
  shouldAutoPromote,
  wantedDeployments,
} from '../src/index.ts';

const deployment = (number: number, over: Partial<DeploymentRef> = {}): DeploymentRef => ({
  id: `d${number}`,
  number,
  branch: 'main',
  state: 'ready',
  retiredAt: null,
  ...over,
});
const ids = (list: Iterable<{ id: string }>) => [...list].map((d) => d.id);

describe('states', () => {
  it('only moves forward, apart from a retry', () => {
    expect(canTransition('queued', 'building')).toBe(true);
    expect(canTransition('building', 'queued')).toBe(true);
    expect(canTransition('queued', 'ready')).toBe(false);
    expect(canTransition('waiting', 'building')).toBe(false);
    expect(canTransition('building', 'ready')).toBe(false);
  });

  it('never leaves a final state', () => {
    for (const from of ['ready', 'failed', 'canceled'] as const) {
      expect(isFinished(from)).toBe(true);
      expect(canTransition(from, 'queued')).toBe(false);
    }
  });
});

describe('promotion', () => {
  const project = { productionBranch: 'main', autoPromote: true };

  it('promotes the first and any newer deployment of the production branch', () => {
    expect(shouldAutoPromote(project, deployment(1), undefined)).toBe(true);
    expect(shouldAutoPromote(project, deployment(2), deployment(1))).toBe(true);
  });

  it('does not let a slow, older build replace a newer one', () => {
    expect(shouldAutoPromote(project, deployment(1), deployment(2))).toBe(false);
  });

  it('ignores other branches and paused projects', () => {
    expect(shouldAutoPromote(project, deployment(2, { branch: 'feature' }), deployment(1))).toBe(false);
    expect(shouldAutoPromote({ ...project, autoPromote: false }, deployment(2), deployment(1))).toBe(false);
  });

  it('pauses after going back, not after going forward', () => {
    expect(pausesAutoPromote(deployment(1), deployment(2))).toBe(true);
    expect(pausesAutoPromote(deployment(2), deployment(1))).toBe(false);
    expect(pausesAutoPromote(deployment(1), undefined)).toBe(false);
  });
});

describe('what runs', () => {
  it('is production plus the newest ready deployment of each branch', () => {
    const all = [
      deployment(1),
      deployment(2),
      deployment(3, { state: 'failed' }),
      deployment(4, { branch: 'feature' }),
      deployment(5, { branch: 'feature' }),
      deployment(6, { branch: 'feature', state: 'building' }),
    ];
    expect(ids(wantedDeployments(all, 'd1'))).toEqual(['d1', 'd2', 'd5']);
    expect(ids(wantedDeployments(all, null))).toEqual(['d2', 'd5']);
  });

  it('is only the live version if the app keeps data, plus previews', () => {
    const all = [
      deployment(1, { target: 'production' }),
      deployment(2, { target: 'production' }),
      deployment(3, { target: 'preview', branch: 'feature' }),
    ];
    expect(ids(wantedDeployments(all, 'd1', true))).toEqual(['d1', 'd3']);
    expect(ids(wantedDeployments(all, null, true))).toEqual(['d3']);
  });

  it('leaves out closed branches, but never production', () => {
    const retiredAt = new Date();
    const all = [deployment(1, { retiredAt }), deployment(2, { branch: 'feature', retiredAt })];
    expect(ids(wantedDeployments(all, 'd1'))).toEqual(['d1']);
  });

  it('keeps images for rollback, however many previews there are', () => {
    const production = [1, 2, 3, 4, 5].map((n) => ({ ...deployment(n), target: 'production' as const }));
    const previews = [6, 7, 8, 9].map((n) => ({ ...deployment(n, { branch: 'feature' }), target: 'preview' as const }));
    const keep = imagesToKeep([...production, ...previews], 'd1', 2);
    expect([...keep].sort()).toEqual(['d1', 'd4', 'd5', 'd9']);
  });
});

describe('hostnames', () => {
  it('keeps simple branch names readable', () => {
    expect(branchHost('shop', 'new-cart', 'apps.test')).toBe('shop-git-new-cart.apps.test');
  });

  it('gives branches that look alike different addresses', () => {
    const hosts = ['feature/a', 'feature-a', 'Feature-a', 'feature_a'].map((b) => branchHost('shop', b, 'apps.test'));
    expect(new Set(hosts).size).toBe(4);
  });

  it('stays a valid DNS label for any branch name', () => {
    const names = ['x'.repeat(200), `${'x'.repeat(200)}y`, '日本語', 'a'.repeat(40) + '/' + '-'.repeat(60), '$(reboot)'];
    const labels = names.map((b) => branchHost('p'.repeat(40), b, 'apps.test').split('.')[0]!);
    for (const label of labels) expect(label).toMatch(/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/);
    expect(new Set(labels).size).toBe(names.length);
  });
});

describe('routes', () => {
  const options = { domain: 'apps.test', dashboard: { host: 'levi.test', url: 'http://web:3000' }, entryPoint: 'websecure', metricsHost: 'm.invalid' };
  const shop: RoutedProject = {
    slug: 'shop',
    productionBranch: 'main',
    productionDeploymentId: 'd1',
    deployments: [deployment(1), deployment(2), deployment(3, { branch: 'feature' })],
  };

  it('points production at the pointer, not at the newest deployment', () => {
    const hosts = hostnames([shop], 'apps.test');
    expect(hosts.get('shop.apps.test')).toEqual({ deploymentId: 'd1', production: true });
    expect(hosts.get('shop-git-main.apps.test')?.deploymentId).toBe('d2');
    expect(hosts.get('shop-git-feature.apps.test')?.deploymentId).toBe('d3');
    expect(hosts.get(deploymentHost('shop', 'd3', 'apps.test'))?.deploymentId).toBe('d3');
  });

  it('lets a production name win over a deployment address of another project', () => {
    const other: RoutedProject = { ...shop, slug: 'shop-d2', productionDeploymentId: 'd9', deployments: [deployment(9)] };
    expect(hostnames([shop, other], 'apps.test').get('shop-d2.apps.test')?.deploymentId).toBe('d9');
  });

  it('marks everything except production as noindex', () => {
    const { http } = JSON.parse(renderRoutes([shop], options).content);
    expect(http.routers['host-shop-apps-test'].middlewares).toBeUndefined();
    expect(http.routers['host-shop-git-main-apps-test'].middlewares).toEqual(['noindex']);
  });

  it('has a revision that depends only on the routes', () => {
    const first = renderRoutes([shop], options);
    expect(renderRoutes([structuredClone(shop)], options)).toEqual(first);
    expect(renderRoutes([{ ...shop, productionDeploymentId: 'd2' }], options).revision).not.toBe(first.revision);
  });

  it('always serves the dashboard, above any app', () => {
    const { http } = JSON.parse(renderRoutes([], options).content);
    expect(http.routers['levi-dashboard']).toMatchObject({ rule: 'Host(`levi.test`)', priority: 10_000, entryPoints: ['websecure'] });
  });
});
