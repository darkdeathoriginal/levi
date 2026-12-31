// Messages about apps and builds, sent to an imitation of Telegram.
import { containerName, healthHost } from '@levi/core';
import { createDeployment, deleteEnvVar, findDeployment, listAlerts, type Project, setEnvVar } from '@levi/db';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deploy, deployOk, docker, dockerStatus, get, newProject, pool, PREFIX, push, stack, waitFor, WORKER } from './stack.ts';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const TELEGRAM = 'levi-test-telegram';
const TOKEN = `123456:${'x'.repeat(20)}secret${'x'.repeat(10)}`;
const slug = `${PREFIX}alerts`;

/** Prints each message it gets. POST /say adds something that a person wrote to the bot. */
const SERVER = `
const updates = [];
require('http').createServer((q, r) => {
  let b = '';
  q.on('data', (d) => b += d);
  q.on('end', () => {
    const body = JSON.parse(b || '{}');
    const send = (result, status = 200) => { r.writeHead(status); r.end(JSON.stringify({ ok: status < 400, result, description: 'no' })); };
    if (q.url === '/say') { updates.push({ update_id: updates.length + 1, message: body }); return send(true); }
    const [, token, method] = q.url.split('/');
    if (token !== 'bot${TOKEN}') return send(undefined, 401);
    if (method === 'getMe') return send({ username: 'levi_test_bot' });
    if (method === 'getUpdates') return setTimeout(() => send(updates.filter((u) => u.update_id >= body.offset)), 200);
    console.log(body.chat_id + ' ' + body.text);
    send({});
  });
}).listen(80)`;

async function up(env: Record<string, string> = {}) {
  const files = ['-f', 'infra/compose.yml', '-f', 'infra/compose.dev.yml'];
  await promisify(execFile)('docker', ['compose', ...files, 'up', '-d', '--no-build', '--wait'], { cwd: root, env: { ...process.env, ...env } });
}
const sent = () => docker('logs', TELEGRAM);
const message = (text: string) => waitFor(`"${text}"`, async () => (await sent()).split('\n').find((m) => m.includes(text)), 90_000);
const mine = async () => (await listAlerts(db)).filter((a) => a.message.startsWith(slug)).map((a) => a.message);

/** Not "docker pause": Levi starts an app again that Docker does not call running. -1 is everything but the first process. */
const signalApp = (signal: 'STOP' | 'CONT') => docker('exec', app, 'sh', '-c', `kill -${signal} -1`);

let project: Project;
let app: string;

beforeAll(async () => {
  await deleteTestProjects();
  await push(slug, 'node-server');
  project = await newProject('alerts');
  app = containerName((await deployOk(project)).id);
  await docker('run', '-d', '--name', TELEGRAM, '--network', 'levi_control', 'node:22-bookworm', 'node', '-e', SERVER);
  await up({ LEVI_TELEGRAM_API: `http://${TELEGRAM}`, LEVI_TELEGRAM_TOKEN: TOKEN, LEVI_TELEGRAM_CHAT: '42', LEVI_ALERT_AFTER_SECONDS: '6' });
});

afterAll(async () => {
  await dockerStatus('rm', '--force', TELEGRAM);
  await up();
  await deleteTestProjects();
  await pool.end();
});

it('says when an app is down, and when it is back', async () => {
  await signalApp('STOP');
  expect(await message('is down')).toMatch(new RegExp(`^42 Levi: ${slug} is down: it does not answer\\. http.*/projects/${slug}/logs$`));
  expect(await mine()).toEqual([`${slug} is down: it does not answer`]);
  await signalApp('CONT');
  await message('solved after 1 minute');
  expect(await mine()).toEqual([]);
  expect((await sent()).split('\n').filter((m) => m.includes(slug)).length).toBe(2);
});

it('says when an app keeps crashing, although it comes back each time', async () => {
  const restarts = async () => Number(await docker('inspect', '--format', '{{.RestartCount}}', app));
  for (let n = await restarts(), end = n + 3; n < end; n++) {
    await waitFor('the app', async () => (await get(`${slug}.${stack.domain}`).catch(() => undefined))?.status === 200);
    await docker('exec', app, 'sh', '-c', 'kill -9 $(cat /proc/1/task/1/children)');
    await waitFor('the restart', async () => (await restarts()) > n);
  }
  await message('keeps crashing: it was restarted 3 times in the last 10 minutes');
});

it('says when a new version fails, without what the app printed, and when deploying works again', async () => {
  await setEnvVar(db, stack.key, project.id, 'production', 'CRASH', '1');
  const failed = await deploy(project);
  expect(failed.error).toContain('crashing on purpose');
  const text = await message('a new version of');
  expect(text).toContain(`${slug} failed. The app stopped while starting, with exit code 9. The version before keeps running. http`);
  expect(text).toContain(`/deployments/${failed.id}`);
  expect(await sent()).not.toContain('on purpose');

  await deleteEnvVar(db, project.id, 'production', 'CRASH');
  await deployOk(project);
  await message(`${slug} deploys again`);
  // The new version has not crashed.
  await message(`It was: ${slug} keeps crashing`);
  await deployOk(project);
  expect((await sent()).split('deploys again').length).toBe(2);
});

it('says when it gives up a version because the worker stopped again and again', async () => {
  const { id } = await createDeployment(db, stack.key, project, {});
  await waitFor('the build', async () => (await findDeployment(db, id))?.state === 'building');
  await docker('kill', WORKER);
  await pool.query('update deployments set attempts = 3 where id = $1', [id]);
  await docker('start', WORKER);
  expect(await message('The worker stopped 3 times')).toContain(`a new version of ${slug} failed. The worker stopped 3 times during this deployment. The version before`);
  expect((await findDeployment(db, id))?.state).toBe('failed');
});

it('does not let visitors use the entrance for these checks', async () => {
  const live = (await docker('ps', '--filter', 'label=levi.deployment', '--format', '{{.Names}}')).split('\n').find((n) => n.startsWith('levi-app-'))!;
  expect((await get(healthHost(live.replace('levi-app-', '')))).status).toBe(404);
});

it('finds the chat of the person at the terminal, not of anyone else', async () => {
  const setup = spawn('docker', ['exec', '-i', WORKER, 'node', 'apps/worker/src/telegram-setup.ts']);
  let [out, err] = ['', ''];
  setup.stdout.on('data', (d) => (out += d));
  setup.stderr.on('data', (d) => (err += d));
  const ended = new Promise((resolve) => setup.on('close', resolve));
  setup.stdin.end(`${TOKEN}\n`);
  const code = await waitFor('the link', async () => /levi_test_bot\?start=(\w+)/.exec(err)?.[1]);
  const say = (text: string, id: number, type = 'private') =>
    docker('exec', TELEGRAM, 'node', '-e', `fetch('http://127.0.0.1/say', { method: 'POST', body: '${JSON.stringify({ text, chat: { id, type } })}' })`);
  await say('/start', 1);
  await say('/start 0000', 2);
  await say(`/start ${code}`, -3, 'group');
  await say(`/start ${code}`, 4);
  expect(await ended).toBe(0);
  expect(out.trim()).toBe('4');

  const test = await docker('exec', WORKER, 'node', 'apps/worker/src/alert-test.ts');
  expect(test).toContain('Sent a test message to Telegram');
  await message('this is a test');
  const { stdout, stderr } = await promisify(execFile)('docker', ['logs', WORKER]);
  expect(stdout + stderr).not.toContain('secret');
});
