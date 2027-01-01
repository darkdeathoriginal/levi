import { describe, expect, it } from 'vitest';
import {
  branchHost,
  canTransition,
  type DeploymentRef,
  deploymentHost,
  hostnames,
  imagesToKeep,
  liveHost,
  isFinished,
  mayPause,
  parseDomain,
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

describe('domains', () => {
  it('reads what people paste', () => {
    const cases = { 'Shop.Example.com': 'shop.example.com', ' https://example.com/ ': 'example.com', 'example.com.': 'example.com', 'bücher.example': 'xn--bcher-kva.example' };
    for (const [entered, host] of Object.entries(cases)) expect(parseDomain(entered)).toBe(host);
  });

  it('refuses everything that is not one name', () => {
    const wrong = ['', 'shop', '*.example.com', '1.2.3.4', '[::1]', 'example.com/shop', 'example.com:8080', 'a b.com', 'a_b.com', '-a.com', 'a..com', 'me@example.com', 'x`)||Host(`y.com', `${'a'.repeat(64)}.com`];
    for (const entered of wrong) expect(() => parseDomain(entered), entered).toThrow();
  });
});

describe('routes', () => {
  const options = { domain: 'apps.test', dashboard: { host: 'levi.test', url: 'http://web:3000' }, dashboardUrl: 'https://levi.test', entryPoint: 'websecure', metricsHost: 'm.invalid', domainToken: 'token' };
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
    expect(http.routers['host-shop--git--main-apps-test'].middlewares).toEqual(['noindex']);
  });

  it('asks for the password at previews only', () => {
    const domains = [{ host: 'example.com', connectedAt: new Date() }];
    const open = renderRoutes([{ ...shop, domains }], options);
    const locked = renderRoutes([{ ...shop, domains, previewPassword: 'stored' }, { ...shop, slug: 'other', productionDeploymentId: null }], options);
    const { routers, middlewares } = JSON.parse(locked.content).http;
    const asking = Object.keys(routers).filter((name) => routers[name].middlewares?.includes('password-shop'));
    expect(asking).toEqual(['host-shop--d1-apps-test', 'host-shop--d2-apps-test', 'host-shop--d3-apps-test', 'host-shop--git--feature-apps-test', 'host-shop--git--main-apps-test']);
    for (const name of asking) expect(routers[name].middlewares).toEqual(['noindex', 'uncached', 'password-shop']);
    expect(middlewares['password-shop'].forwardAuth).toMatchObject({ address: 'http://web:3000/api/previews/check?project=shop', trustForwardHeader: false });
    // The routes are readable for more programs than the database.
    expect(locked.content).not.toContain('stored');
    expect(open.content).not.toContain('forwardAuth');
    expect(renderRoutes([{ ...shop, domains, previewPassword: 'stored' }], options).revision).not.toBe(open.revision);
  });

  it('sends visitors of a paused version past the dashboard, after the password', () => {
    const pausedAt = new Date();
    const deployments = [deployment(1, { pausedAt }), deployment(2), deployment(3, { branch: 'feature', pausedAt })];
    const { http } = JSON.parse(renderRoutes([{ ...shop, previewPassword: 'stored', deployments }], options).content);
    expect(http.routers['host-shop-apps-test']).toMatchObject({ service: 'app-d1', middlewares: ['wake-d1'] });
    expect(http.routers['host-shop--git--feature-apps-test'].middlewares).toEqual(['noindex', 'uncached', 'password-shop', 'wake-d3']);
    expect(http.routers['host-shop--git--main-apps-test'].middlewares).toEqual(['noindex', 'uncached', 'password-shop']);
    expect(http.middlewares['wake-d3'].forwardAuth).toEqual({ address: 'http://web:3000/api/wake?deployment=d3', trustForwardHeader: false, authRequestHeaders: ['Accept'] });
    // What checks an app and what runs its jobs never waits there.
    for (const name of ['health-d1', 'job-d1']) expect(http.routers[name].middlewares).not.toContain('wake-d1');
  });

  it('pauses previews by default, the live version only if asked, and never plain files', () => {
    const project = { pause: 'previews', productionDeploymentId: 'd1' } as const;
    const server = (id: string) => ({ id, kind: 'server' }) as const;
    expect([mayPause(project, server('d1')), mayPause(project, server('d2'))]).toEqual([false, true]);
    expect([mayPause({ ...project, pause: 'all' }, server('d1')), mayPause({ ...project, pause: 'never' }, server('d2'))]).toEqual([true, false]);
    expect(mayPause({ ...project, pause: 'all' }, { id: 'd2', kind: 'static' })).toBe(false);
  });

  it('has an entrance to each live version for the worker only, which does not count as traffic', () => {
    const { http } = JSON.parse(renderRoutes([shop, { ...shop, slug: 'new', productionDeploymentId: null }], options).content);
    const health = Object.keys(http.routers).filter((r) => r.startsWith('health-'));
    expect(health).toEqual(['health-d1']);
    expect(http.routers['health-d1']).toMatchObject({ entryPoints: ['probe'], service: 'health-d1' });
  });

  it('has an entrance for jobs, where the app sees its own public address', () => {
    const domains = [{ host: 'example.com', connectedAt: new Date() }];
    const { http } = JSON.parse(renderRoutes([{ ...shop, domains }, { ...shop, slug: 'new', productionDeploymentId: null }], options).content);
    expect(Object.keys(http.routers).filter((r) => r.startsWith('job-'))).toEqual(['job-d1']);
    expect(http.routers['job-d1']).toMatchObject({ entryPoints: ['probe'], service: 'job-d1', middlewares: ['health', 'job-d1'] });
    expect(http.middlewares['job-d1'].headers.customRequestHeaders).toEqual({ Host: 'example.com', 'X-Forwarded-Host': 'example.com', 'X-Forwarded-Proto': 'https' });
    const local = JSON.parse(renderRoutes([shop], { ...options, dashboardUrl: 'http://levi.localhost:8080' }).content).http;
    expect(local.middlewares['job-d1'].headers.customRequestHeaders).toMatchObject({ Host: 'shop.apps.test:8080', 'X-Forwarded-Proto': 'http' });
  });

  it('has a revision that depends only on the routes', () => {
    const first = renderRoutes([shop], options);
    expect(renderRoutes([structuredClone(shop)], options)).toEqual(first);
    expect(renderRoutes([{ ...shop, productionDeploymentId: 'd2' }], options).revision).not.toBe(first.revision);
  });

  describe('with domains', () => {
    const connectedAt = new Date();
    const own = (host: string, connected = true) => ({ host, connectedAt: connected ? connectedAt : null });

    it('serves the live version, and nothing before there is one', () => {
      const domains = [own('example.com'), own('www.example.com', false)];
      const hosts = hostnames([{ ...shop, domains }], 'apps.test');
      for (const { host } of domains) expect(hosts.get(host)).toEqual({ deploymentId: 'd1', production: true });
      expect(hostnames([{ ...shop, productionDeploymentId: null, domains }], 'apps.test').has('example.com')).toBe(false);
    });

    it('lets a project keep its own name, and a domain win over a preview', () => {
      const other: RoutedProject = { ...shop, slug: 'other', productionDeploymentId: 'd9', deployments: [deployment(9)] };
      const hosts = hostnames([{ ...other, domains: [own('shop.apps.test'), own('shop-d2.apps.test')] }, shop], 'apps.test');
      expect(hosts.get('shop.apps.test')?.deploymentId).toBe('d1');
      expect(hosts.get('shop-d2.apps.test')?.deploymentId).toBe('d9');
    });

    it('asks for a certificate only once the name leads here, and only if the wildcard does not cover it', () => {
      const domains = [own('new.example.com', false), own('old.example.com'), own('extra.apps.test')];
      const { routers } = JSON.parse(renderRoutes([{ ...shop, domains }], options).content).http;
      expect(routers['host-new-example-com'].tls).toEqual({});
      expect(routers['host-old-example-com'].tls).toEqual({ certResolver: 'domains' });
      expect(routers['check-old-example-com']).toMatchObject({ tls: { certResolver: 'domains' }, middlewares: ['domain-check'] });
      expect(routers['host-extra-apps-test'].tls).toBeUndefined();
      expect(routers['host-shop-apps-test'].tls).toBeUndefined();
      const plain = JSON.parse(renderRoutes([{ ...shop, domains }], { ...options, entryPoint: 'web' }).content).http;
      expect(JSON.stringify(plain.routers)).not.toContain('tls');
    });

    it('keeps names apart that differ only in a dash and a dot', () => {
      const domains = [own('a-b.com'), own('a.b.com')];
      const { routers } = JSON.parse(renderRoutes([{ ...shop, domains }], options).content).http;
      const rules = Object.values(routers).map((r) => (r as { rule: string }).rule);
      for (const { host } of domains) expect(rules).toContain(`Host(\`${host}\`)`);
    });

    it('shows the first one that works as the address', () => {
      expect(liveHost('shop', 'apps.test')).toBe('shop.apps.test');
      expect(liveHost('shop', 'apps.test', [own('new.com', false)])).toBe('shop.apps.test');
      expect(liveHost('shop', 'apps.test', [own('new.com', false), own('old.com'), own('older.com')])).toBe('old.com');
    });
  });

  it('always serves the dashboard, above any app', () => {
    const { http } = JSON.parse(renderRoutes([], options).content);
    expect(http.routers['levi-dashboard']).toMatchObject({ rule: 'Host(`levi.test`) && !PathPrefix(`/api/previews/check`) && !PathPrefix(`/api/wake`)', priority: 10_000, entryPoints: ['websecure'] });
  });
});
