// Attacks from the inside: what a hacked app or a malicious package could try.
import { containerName, deploymentHost, productionHost } from '@levi/core';
import { type Deployment, setPreviewPassword } from '@levi/db';
import { setTimeout as sleep } from 'node:timers/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { db, deleteTestProjects, deploy, deployOk, docker, get, logOf, newProject, pool, PREFIX, push, stack, traffic, waitFor, WORKER } from './stack.ts';

beforeAll(deleteTestProjects);
afterAll(async () => {
  await deleteTestProjects();
  await pool.end();
});

/** Whether something in this container can open a connection. */
const canReach = async (container: string, host: string, port: number) =>
  (await docker('exec', container, 'node', '-e', `
    const s = require('net').connect({ host: '${host}', port: ${port}, timeout: 3000 });
    const say = (text) => { console.log(text); process.exit(); };
    s.on('connect', () => say('open')).on('timeout', () => say('closed')).on('error', () => say('closed'));`)) === 'open';

it('does not read files of the worker for a build', async () => {
  await push(`${PREFIX}hostile`, 'hostile-build');
  const deployment = await deploy(await newProject('hostile'));
  expect(deployment.state).toBe('failed');
  const key = (await docker('exec', WORKER, 'cat', '/run/secrets/master_key')).trim();
  expect(key.length).toBeGreaterThan(40);
  // Compared without the key itself, so that a failure of this test does not print it.
  const seen = `${deployment.error}\n${await waitFor('the log', () => logOf(deployment.id))}`;
  expect(seen.includes(key), 'the master key is in the error or the log').toBe(false);
});

describe('an app', () => {
  let attacker: Deployment;
  let victim: Deployment;

  beforeAll(async () => {
    for (const name of ['attacker', 'victim']) await push(PREFIX + name, 'node-server');
    await push(`${PREFIX}victim`, 'node-server', 'secret');
    attacker = await deployOk(await newProject('attacker'));
    const project = await newProject('victim');
    await deployOk(project);
    victim = await deployOk(project, 'secret');
    await setPreviewPassword(db, project.id, 'open sesame');
    const host = deploymentHost(project.slug, victim.id, stack.domain);
    await waitFor('the preview to be locked', async () => (await get(host)).status === 401);
  });

  it('cannot reach another one, not even past the password of a preview', async () => {
    const [info] = JSON.parse(await docker('inspect', containerName(victim.id)));
    const addresses = Object.values(info.NetworkSettings.Networks as Record<string, { IPAddress: string }>).map((n) => n.IPAddress);
    expect(addresses.length).toBeGreaterThan(0);
    for (const target of [containerName(victim.id), ...addresses]) expect(await canReach(containerName(attacker.id), target, 3000), target).toBe(false);
  });

  it('cannot use the entry point that is for the worker only', async () => {
    expect(await canReach(containerName(attacker.id), 'levi-traefik-1', 80)).toBe(true); // the check itself works
    expect(await canReach(containerName(attacker.id), 'levi-traefik-1', 8082)).toBe(false);
  });

  it('gets a network of its own while it runs, if it is from before there were any', async () => {
    const name = containerName(attacker.id);
    const networks = async () => Object.keys(JSON.parse(await docker('inspect', name))[0].NetworkSettings.Networks);
    const visitors = traffic(productionHost(`${PREFIX}attacker`, stack.domain), '/');
    await docker('network', 'connect', 'levi_apps', name);
    await docker('restart', WORKER);
    await waitFor('the move', async () => (await networks().catch(() => [])).join() === `levi_net_${attacker.id}`, 90_000);
    await sleep(3_000);
    const { count, failures } = await visitors.stop();
    expect(count).toBeGreaterThan(100);
    expect(failures).toEqual([]);
    const all = await docker('ps', '--all', '--filter', `label=levi.deployment=${attacker.id}`, '--format', '{{.Names}}');
    expect(all).toBe(name);
  });

  it('is reachable again soon after Traefik was made anew', async () => {
    const host = productionHost(`${PREFIX}attacker`, stack.domain);
    await docker('network', 'disconnect', `levi_net_${attacker.id}`, 'levi-traefik-1');
    await docker('restart', 'levi-traefik-1');
    await waitFor('the app', async () => (await get(host).catch(() => undefined))?.status === 200, 20_000);
  });

  it('leaves no network behind', async () => {
    await deleteTestProjects();
    const left = async () => docker('network', 'ls', '--filter', `label=levi.deployment=${attacker.id}`, '--format', '{{.Name}}');
    await waitFor('the network to go', async () => (await left()) === '');
  });
});
