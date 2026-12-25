import { DOMAIN_CHECK_PATH, productionHost } from '@levi/core';
import { addDomain, createProject, findLiveHost, listDomains, removeDomain, requestProjectDeletion } from '@levi/db';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, docker, get, newProject, pool, PREFIX, push, stack, waitFor, WORKER } from './stack.ts';

const OWN = 'shop.e2e-own.test';
const addresses = { appsDomain: stack.domain, dashboardUrl: stack.dashboardUrl };
const levisName = productionHost(`${PREFIX}domains`, stack.domain);
const CHECK_MS = 100_000; // the longest pause between two checks is a minute

let project: Awaited<ReturnType<typeof newProject>>;
const domain = async () => (await listDomains(db, [project.id]))[0];

/** Decides where the worker finds a name, in place of a DNS record. */
const pointTo = (ip: string) =>
  docker('exec', '--user', 'root', WORKER, 'sh', '-c', `grep -v '${OWN}' /etc/hosts > /tmp/hosts; echo '${ip} ${OWN}' >> /tmp/hosts; cat /tmp/hosts > /etc/hosts`);

beforeAll(async () => {
  await deleteTestProjects();
  await push(`${PREFIX}domains`, 'vite');
  project = await newProject('domains');
  await deployOk(project);
  // Inside the worker, one address stands for this server and another for somebody else's.
  const port = new URL(stack.dashboardUrl).port;
  const servers = `
    const net = require('net');
    net.createServer((s) => { const t = net.connect(80, 'traefik'); s.pipe(t).pipe(s); for (const e of [s, t]) e.on('error', () => s.destroy()); }).listen(${port}, '127.0.0.1');
    require('http').createServer((q, r) => { r.statusCode = 404; r.end(); }).listen(${port}, '127.0.0.2');`;
  await docker('exec', '--detach', WORKER, 'node', '-e', servers);
});

afterAll(async () => {
  await docker('restart', WORKER); // also forgets the names and the two servers
  await deleteTestProjects();
  await pool.end();
});

it('serves the live version at a domain at once, and says that DNS is missing', async () => {
  expect(await addDomain(db, project.id, `https://${OWN.toUpperCase()}/`, addresses)).toBe(OWN);
  await waitFor('the app', async () => (await get(OWN, '/hello.txt')).body === 'a static file\n');
  expect((await get(OWN)).headers['x-robots-tag']).toBeUndefined();
  await waitFor('the check', async () => (await domain())?.problem?.includes('no DNS record'));
  expect((await domain())!.connectedAt).toBeNull();
  expect(await findLiveHost(db, project, stack.domain)).toBe(levisName);
});

it('notices a domain that leads to another server', async () => {
  await pointTo('127.0.0.2');
  await waitFor('the check', async () => (await domain())?.problem?.includes('somewhere else, which answered with status 404'), CHECK_MS);
  expect((await domain())!.connectedAt).toBeNull();
});

it('connects once the name leads here, and then shows it as the main address', async () => {
  await pointTo('127.0.0.1');
  await waitFor('the check', async () => (await domain())?.connectedAt, CHECK_MS);
  expect((await domain())!.problem).toBeNull();
  expect(await findLiveHost(db, project, stack.domain)).toBe(OWN);
  // Only the exact path is taken from the app.
  expect((await get(OWN, DOMAIN_CHECK_PATH)).status).toBe(418);
  expect((await get(levisName, DOMAIN_CHECK_PATH)).status).not.toBe(418);
  expect((await get(levisName, '/hello.txt')).body).toBe('a static file\n');
});

it('gives a name to one project only', async () => {
  const other = await newProject('domains-other');
  await expect(addDomain(db, other.id, OWN, addresses)).rejects.toThrow(`already belongs to the project "${project.slug}"`);
  await expect(addDomain(db, other.id, levisName, addresses)).rejects.toThrow('already belongs');
  await expect(addDomain(db, other.id, new URL(stack.dashboardUrl).hostname, addresses)).rejects.toThrow('belongs to the dashboard');
  await expect(addDomain(db, other.id, `x-git-main.${stack.domain}`, addresses)).rejects.toThrow('previews');

  // A second name under the domain for apps is fine, but then no project can get it.
  const extra = `${PREFIX}extra`;
  await addDomain(db, project.id, `${extra}.${stack.domain}`, addresses);
  await waitFor('the app', async () => (await get(`${extra}.${stack.domain}`, '/hello.txt')).status === 200);
  const input = { slug: extra, repoUrl: `file:///test-repos/${extra}` };
  await expect(createProject(db, input, { allowFile: true, appsDomain: stack.domain })).rejects.toThrow('already belongs');
});

it('stops serving a removed domain, and frees those of a deleted project', async () => {
  await removeDomain(db, project.id, OWN);
  await waitFor('the name to be gone', async () => (await get(OWN)).status === 404);
  expect((await get(levisName)).status).toBe(200);

  await addDomain(db, project.id, OWN, addresses);
  const next = await newProject('domains-next');
  await requestProjectDeletion(db, project.id);
  expect(await addDomain(db, next.id, OWN, addresses)).toBe(OWN);
});
