// Apps stop when nobody uses them, and start again for the next visitor.
import { branchHost, containerName, databaseToken, productionHost } from '@levi/core';
import { addJob, type Deployment, findDeployment, listAlerts, listJobs, type Project, requestJob, setEnvVar, setPause, setPreviewPassword } from '@levi/db';
import { execFile } from 'node:child_process';
import http from 'node:http';
import type { Duplex } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, docker, dockerStatus, get, newProject, pool, PREFIX, push, stack, traffic, waitFor, WORKER } from './stack.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const PAUSE_SECONDS = 6;
const slug = `${PREFIX}pause`;
const live = productionHost(slug, stack.domain);
const preview = branchHost(slug, 'feature', stack.domain);

let project: Project;
let production: Deployment;
let feature: Deployment;

async function up(env: Record<string, string> = {}) {
  const files = ['-f', 'infra/compose.yml', '-f', 'infra/compose.dev.yml'];
  await promisify(execFile)('docker', ['compose', ...files, 'up', '-d', '--no-build', '--wait', 'worker', 'web'], { cwd: root, env: { ...process.env, ...env } });
}

const inspect = (d: Deployment, format: string) => docker('inspect', '--format', format, containerName(d.id));
/** Not while its container is being replaced. */
const runs = async (d: Deployment) => (await dockerStatus('inspect', '--format', '{{.State.Running}}', containerName(d.id))).output.trim() === 'true';
const startedAt = (d: Deployment) => inspect(d, '{{.State.StartedAt}}');
const isPaused = async (d: Deployment) => (await findDeployment(db, d.id))!.pausedAt !== null && !(await runs(d));
/** After many visits at once, the proxy keeps a spare connection for 90 seconds, which counts as a visitor. */
const PAUSED_MS = 150_000;
const paused = (d: Deployment) => waitFor(`${d.branch} to be paused`, () => isPaused(d), PAUSED_MS);
const settled = (d: Deployment) => waitFor('the routes to lead to the app', async () => (await findDeployment(db, d.id))!.pausedAt === null);

function send(host: string, path: string, body: Buffer): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port: stack.port, method: 'POST', path, headers: { host }, agent: false }, (response) => {
      const parts: Buffer[] = [];
      response.on('data', (part: Buffer) => parts.push(part)).on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode!, body: Buffer.concat(parts) }));
    });
    request.on('error', reject).end(body);
  });
}

/** Opens a WebSocket, and waits for the first message of the app. */
function openSocket(host: string): Promise<{ socket: Duplex; message: string }> {
  return new Promise((resolve, reject) => {
    const headers = { host, connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': Buffer.alloc(16).toString('base64') };
    const request = http.get({ host: '127.0.0.1', port: stack.port, headers, agent: false }, (response) => reject(new Error(`Status ${response.statusCode}`)));
    request.on('error', reject).on('upgrade', (_, socket, head) => {
      const done = (data: Buffer) => resolve({ socket, message: data.subarray(2).toString() });
      if (head.length) done(head);
      else socket.once('data', done);
    });
  });
}

beforeAll(async () => {
  await deleteTestProjects();
  await up({ LEVI_PAUSE_AFTER_SECONDS: String(PAUSE_SECONDS) });
  await push(slug, 'node-server');
  await push(slug, 'node-server', 'feature');
  project = await newProject('pause', { storage: ['data'] });
  production = await deployOk(project);
  feature = await deployOk(project, 'feature');
});

afterAll(async () => {
  await up();
  await deleteTestProjects();
  await pool.end();
});

it('pauses a preview, but not the live version, and starts it once for everyone who comes', async () => {
  await paused(feature);
  expect(await runs(production)).toBe(true);
  const replies = await Promise.all(Array.from({ length: 12 }, () => get(preview)));
  expect(replies.map((r) => r.status)).toEqual(Array(12).fill(200));
  expect(replies[0]!.headers['x-robots-tag']).toBe('noindex');
  // The app notes every start.
  expect(JSON.parse(replies[0]!.body).events).toEqual(['start', 'stop', 'start']);
  await settled(feature);
  expect((await get(preview)).status).toBe(200);
});

it('passes on an upload that arrives while the app is paused', async () => {
  await paused(feature);
  const body = Buffer.alloc(3_000_000, 'levi');
  const reply = await send(preview, '/echo', body);
  expect(reply.status).toBe(200);
  expect(reply.body.equals(body)).toBe(true);
});

it('opens a WebSocket to a paused app, and does not pause it while someone is connected', async () => {
  await paused(feature);
  const { socket, message } = await openSocket(preview);
  expect(message).toBe('hello over a socket');
  const start = await startedAt(feature);
  await sleep((PAUSE_SECONDS * 3 + 5) * 1_000);
  expect([await runs(feature), await startedAt(feature)]).toEqual([true, start]);
  socket.destroy();
  await paused(feature);
});

it('does not start a locked preview for someone without the password', async () => {
  await setPreviewPassword(db, project.id, 'open sesame');
  try {
    // Until the lock is there, this visits the app itself. So it is paused only after that.
    await waitFor('the lock', async () => (await get(preview)).status === 401);
    await paused(feature);
    const before = await startedAt(feature);
    for (let i = 0; i < 5; i++) expect((await get(preview)).status).toBe(401);
    await sleep(3_000);
    expect([await isPaused(feature), await startedAt(feature)]).toEqual([true, before]);
  } finally {
    await setPreviewPassword(db, project.id, null);
  }
  await waitFor('the preview to open', async () => (await get(preview)).status === 200);
});

it('keeps the questions of the proxy away from visitors', async () => {
  const own = new URL(stack.dashboardUrl).hostname;
  expect((await get(own, `/api/wake?deployment=${feature.id}`)).status).toBe(404);
});

it('loses no request while it pauses an app', async () => {
  await paused(feature);
  // Visits come exactly when it is about to be paused.
  for (const wait of [0, 300, 700, 1_200]) {
    await get(preview);
    await settled(feature);
    await waitFor('pausing to begin', async () => (await findDeployment(db, feature.id))!.pausedAt !== null, PAUSED_MS);
    await sleep(wait);
    const visitors = traffic(preview, '/');
    await sleep(9_000);
    const { failures, count } = await visitors.stop();
    expect(failures, `after ${wait} ms`).toEqual([]);
    expect(count).toBeGreaterThan(8);
  }
});

it('pauses the live version when asked, keeps its data, and starts it for a job', async () => {
  await get(live, '/visit');
  const { visits } = JSON.parse((await get(live)).body);
  await setPause(db, project.id, 'all');
  await paused(production);
  // Longer than an app may be down before someone is told.
  await sleep(5_000);
  expect((await listAlerts(db)).filter((a) => a.message.startsWith(slug))).toEqual([]);

  await addJob(db, project.id, { path: '/job', every: 'day', time: '03:00', timeZone: 'UTC' });
  const [job] = await listJobs(db, project.id);
  await requestJob(db, project.id, job!.id);
  const run = await waitFor('the job', async () => (await listJobs(db, project.id))[0]!.runs.find((r) => r.finishedAt));
  expect(run.error).toBeNull();
  expect(JSON.parse((await get(live)).body).visits).toBe(visits);
});

it('leaves paused apps alone after a restart of the worker, and starts one that lost its container', async () => {
  await Promise.all([paused(production), paused(feature)]);
  const before = await startedAt(production);
  await docker('restart', WORKER);
  await waitFor('the worker', async () => (await docker('inspect', '--format', '{{.State.Health.Status}}', WORKER)) === 'healthy', 90_000);
  await sleep(5_000);
  expect([await isPaused(production), await startedAt(production)]).toEqual([true, before]);

  await docker('rm', containerName(feature.id));
  expect((await get(preview)).status).toBe(200);

  // A visitor who comes while the worker is away waits for it.
  await docker('stop', WORKER);
  const visit = get(live);
  await sleep(2_000);
  await docker('start', WORKER);
  expect((await visit).status).toBe(200);
});

it('starts a paused app when the dashboard asks, and only for the dashboard', async () => {
  await paused(feature);
  const ask = (token: string) =>
    docker(
      'exec', WORKER, 'node', '-e',
      `fetch('http://127.0.0.1:3001/wake', { method: 'POST', headers: { authorization: 'Bearer ${token}' }, body: '${JSON.stringify({ deploymentId: feature.id, forGood: true })}' }).then((r) => console.log(r.status))`,
    );
  expect(await ask('0'.repeat(64))).toBe('401');
  expect(await isPaused(feature)).toBe(true);
  expect(await ask(databaseToken(stack.key))).toBe('200');
  expect((await findDeployment(db, feature.id))!.pausedAt).toBeNull();
  expect(await runs(feature)).toBe(true);
});

it('runs everything again once pausing is turned off', async () => {
  await Promise.all([paused(production), paused(feature)]);
  await setPause(db, project.id, 'never');
  await waitFor('both to run', async () => (await runs(production)) && (await runs(feature)));
  await sleep((PAUSE_SECONDS * 2 + 3) * 1_000);
  expect([await runs(production), await runs(feature)]).toEqual([true, true]);
});

it('tells a visitor when a paused app is slow, or does not start at all', async () => {
  await setEnvVar(db, stack.key, project.id, 'preview', 'START_MS', '24000');
  const slow = await deployOk(project, 'feature');
  await setPause(db, project.id, 'previews');
  await paused(slow);
  const page = await get(preview, '/', 'text/html');
  expect([page.status, page.headers.refresh]).toEqual([503, '5']);
  expect(page.body).toContain('This app is starting');
  await waitFor('the app', async () => (await get(preview)).status === 200);

  await paused(slow);
  // Without its image and its container, nothing can be started.
  await docker('rm', containerName(slow.id));
  await docker('image', 'rm', '--force', (await findDeployment(db, slow.id))!.image!);
  const failed = await get(preview, '/', 'text/html');
  expect([failed.status, failed.headers.refresh]).toEqual([503, undefined]);
  expect(failed.body).toContain('This app did not start');
});
