import type { Db, ProjectWithDeployments } from '@levi/db';
import { expect, it, vi } from 'vitest';
import type { Config } from '../src/config.ts';
import type { AppContainer, Containers } from '../src/containers.ts';
import { Control } from '../src/control.ts';
import type { Telemetry } from '../src/telemetry.ts';

const world = vi.hoisted(() => ({ state: 'building', containers: [] as unknown[], looks: 0 }));

/** The new version starts right after the clean-up's first look, whichever that is. */
function look<T>(what: () => T): T {
  const seen = what();
  if (++world.looks === 1) {
    world.state = 'starting';
    world.containers = [{ id: 'new', deploymentId: 'd1', running: false, isolated: true, leftover: false } satisfies AppContainer];
  }
  return seen;
}

vi.mock('../src/proxy.ts', () => ({ publishRoutes: async () => undefined }));
vi.mock('@levi/core', async (original) => ({ ...(await original<typeof import('@levi/core')>()), renderRoutes: () => ({}) }));
vi.mock('@levi/db', async (original) => ({
  ...(await original<typeof import('@levi/db')>()),
  pendingPromotions: async () => [],
  loadEverything: async () =>
    look(() => [
      {
        id: 'p1',
        slug: 'shop',
        deletedAt: null,
        productionDeploymentId: null,
        requestedDeploymentId: null,
        storage: [],
        domains: [],
        deployments: [{ id: 'd1', number: 1, branch: 'main', target: 'production', state: world.state, image: null, retiredAt: null }],
      } as unknown as ProjectWithDeployments,
    ]),
}));

it('does not remove the container of a version that starts during the clean-up', async () => {
  const removed: string[] = [];
  const containers = {
    list: async () => look(() => world.containers),
    imageTags: async () => new Set<string>(),
    remove: async (id: string) => void removed.push(id),
    networks: { connectProxy: async () => undefined, removeUnused: async () => undefined },
  } as unknown as Containers;
  const config = { drainMs: 10_000, keepImages: 3 } as Config;
  const control = new Control(config, {} as Db, containers, {} as Telemetry, new AbortController().signal);
  await control.reconcile();
  expect(world.state).toBe('starting');
  await control.reconcile();
  expect(removed).toEqual([]);
});
