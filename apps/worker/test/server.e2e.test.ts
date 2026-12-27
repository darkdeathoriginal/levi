import { createAuth } from '@levi/auth';
import { containerName, productionHost } from '@levi/core';
import { addDomain, allowEmail, findDeployment, listAlerts, listDeployments, listDomains, revokeEmail, setAutoPromote, users } from '@levi/db';
import { eq } from 'drizzle-orm';
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import https from 'node:https';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, expect, it } from 'vitest';
import {
  db,
  deleteTestProjects,
  deploy,
  deployOk,
  docker,
  dockerStatus,
  finished,
  get,
  levi,
  newProject,
  pool,
  PREFIX,
  production,
  push,
  type Reply,
  stack,
  waitFor,
} from './stack.ts';

const run = promisify(execFile);
const root = fileURLToPath(new URL('../../..', import.meta.url));
const backups = path.join(root, 'infra/backups');
const host = productionHost(`${PREFIX}server`, stack.domain);
const EMAIL = 'e2e-server@levi.invalid';
const ALERTS = 'levi-test-alerts';
const dir = mkdtempSync(path.join(tmpdir(), 'levi-'));
const hello = async () => (await get(host, '/hello.txt')).body;

const dumps = () => {
  try {
    return readdirSync(backups).filter((f) => f.endsWith('.dump')).sort();
  } catch {
    return [];
  }
};

async function up(files: string[], env: Record<string, string> = {}) {
  const args = ['infra/compose.yml', ...files].flatMap((f) => ['-f', f]);
  await run('docker', ['compose', ...args, 'up', '-d', '--no-build', '--wait'], { cwd: root, env: { ...process.env, ...env } });
}
const normal = () => up(['infra/compose.dev.yml']);

let project: Awaited<ReturnType<typeof newProject>>;
const before = new Set(dumps());

beforeAll(async () => {
  await deleteTestProjects();
  await push(`${PREFIX}server`, 'vite');
  project = await newProject('server');
  await deployOk(project);
});

afterAll(async () => {
  await dockerStatus('rm', '--force', ALERTS, 'levi-pebble-1', 'levi-challtestsrv-1');
  await normal();
  await dockerStatus('volume', 'rm', 'levi_certs');
  await revokeEmail(db, EMAIL);
  await db.delete(users).where(eq(users.email, EMAIL));
  await deleteTestProjects();
  for (const f of dumps()) if (!before.has(f)) rmSync(path.join(backups, f));
  rmSync(path.join(backups, '.offsite'), { force: true });
  rmSync(dir, { recursive: true, force: true });
  await pool.end();
});

it('goes back to a backup while apps keep running', async () => {
  const live = await production(project);
  const saved = await levi('backup');
  expect(saved.output).toContain('Saved');
  const file = path.join(backups, dumps().at(-1)!);

  await newProject('after-the-backup');
  await setAutoPromote(db, project.id, false);
  const restored = await levi('restore', file, '--yes');
  expect(restored.code, restored.output).toBe(0);
  const list = await levi('list');
  expect(list.output).toContain(`${PREFIX}server`);
  expect(list.output).not.toContain('after-the-backup');
  expect(list.output).not.toContain('auto-promote off');
  expect(await production(project)).toBe(live);
  expect(await hello()).toBe('a static file\n');
  expect((await dockerStatus('inspect', containerName(live!))).code).toBe(0);
});

it('changes nothing if the file is not a backup', async () => {
  const bad = path.join(dir, 'bad.dump');
  writeFileSync(bad, 'not a backup');
  const result = await levi('restore', bad, '--yes');
  expect(result.code).not.toBe(0);
  expect(result.output).toContain('is not a backup');
  expect(await production(project)).not.toBeNull();
});

it('builds an app again whose image is gone, even while automatic promotion is off', async () => {
  const lost = (await findDeployment(db, (await production(project))!))!;
  await setAutoPromote(db, project.id, false);
  await docker('rm', '--force', containerName(lost.id));
  await docker('rmi', lost.image!);
  const fresh = await waitFor('a new build', async () => (await listDeployments(db, project.id, 5)).find((d) => d.number > lost.number), 90_000);
  expect(fresh.commitSha).toBe(lost.commitSha);
  expect((await finished(fresh.id)).state).toBe('ready');
  await waitFor('the app to return', async () => (await hello()) === 'a static file\n');
  expect(await production(project)).toBe(fresh.id);
  expect((await listDeployments(db, project.id, 10)).length).toBe(2);
});

it('serves the dashboard and every app with a trusted wildcard certificate', async () => {
  const here = fileURLToPath(new URL('./https/', import.meta.url));
  copyFileSync(`${here}dns-hook.sh`, path.join(dir, 'dns-hook.sh'));
  const id = await docker('create', 'ghcr.io/letsencrypt/pebble:latest');
  await docker('cp', `${id}:/test/certs/pebble.minica.pem`, path.join(dir, 'pebble-ca.pem'));
  await docker('cp', `${id}:/test/config/pebble-config.json`, path.join(dir, 'pebble.json'));
  await docker('rm', id);
  // Proof over HTTP is looked for at the port that Traefik really uses.
  const config = JSON.parse(readFileSync(path.join(dir, 'pebble.json'), 'utf8'));
  config.pebble.httpPort = 80;
  writeFileSync(path.join(dir, 'pebble.json'), JSON.stringify(config));
  writeFileSync(path.join(dir, 'dns.env'), '');
  const posix = dir.replaceAll('\\', '/');
  await up(['infra/compose.prod.yml', 'apps/worker/test/https/compose.yml'], {
    LEVI_TEST_DIR: posix,
    LEVI_DNS_FILE: `${posix}/dns.env`,
    LEVI_DASHBOARD_HOST: 'levi.example.test',
    LEVI_DASHBOARD_URL: 'https://levi.example.test',
    LEVI_APPS_DOMAIN: 'apps.example.test',
    LEVI_ACME_EMAIL: 'owner@example.test',
    LEVI_ACME_SERVER: 'https://pebble:14000/dir',
    LEVI_DNS_PROVIDER: 'exec',
    LEVI_DNS_RESOLVERS: 'challtestsrv:8053',
    LEVI_DNS_SKIP_CHECKS: 'true',
    LEVI_PUBLIC_HTTP_PORT: '18080',
    LEVI_PUBLIC_HTTPS_PORT: '18443',
  });
  const ca = await docker('exec', 'levi-traefik-1', 'wget', '--no-check-certificate', '-qO-', 'https://pebble:15000/roots/0');

  // Node checks the certificate against this name and this authority only.
  const secure = (name: string, target = '/') =>
    new Promise<Reply & { names: string }>((resolve, reject) => {
      const options = { host: '127.0.0.1', port: 18443, servername: name, path: target, ca, headers: { host: name }, agent: false };
      const request = https.get(options, (response) => {
        const names = (response.socket as import('node:tls').TLSSocket).getPeerCertificate().subjectaltname ?? '';
        let body = '';
        response.on('data', (d) => (body += d));
        response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, body, names }));
      });
      request.on('error', reject);
    });
  const app = `${PREFIX}server.apps.example.test`;
  const reply = await waitFor('the certificates', () => secure(app, '/hello.txt').catch(() => undefined), 120_000);
  expect([reply.status, reply.body]).toEqual([200, 'a static file\n']);
  expect(reply.names).toBe('DNS:*.apps.example.test');
  const login = await waitFor('the dashboard', () => secure('levi.example.test', '/login').catch(() => undefined), 60_000);
  expect(login.status).toBe(200);
  expect((await secure('nothing-here.apps.example.test')).status).toBe(404);

  // A domain that is not under the wildcard: no certificate until its name leads here, then one of its own.
  const own = 'shop.custom.test';
  await addDomain(db, project.id, own, { appsDomain: 'apps.example.test', dashboardUrl: 'https://levi.example.test' });
  const domain = async () => (await listDomains(db, [project.id]))[0]!;
  await waitFor('the check to fail', async () => (await domain()).problem?.includes('no DNS record'));
  await expect(secure(own)).rejects.toThrow();
  const address = await docker('inspect', '--format', '{{.NetworkSettings.Networks.levi_control.IPAddress}}', 'levi-traefik-1');
  const record = JSON.stringify({ host: `${own}.`, addresses: [address] });
  await docker('exec', 'levi-traefik-1', 'wget', '-qO-', '--post-data', record, 'http://challtestsrv:8055/add-a');
  await docker('exec', '--user', 'root', 'levi-worker-1', 'sh', '-c', `echo '${address} ${own}' >> /etc/hosts`);
  const direct = await waitFor('its certificate', () => secure(own, '/hello.txt').catch(() => undefined), 150_000);
  expect([direct.status, direct.body, direct.names]).toEqual([200, 'a static file\n', `DNS:${own}`]);
  // The worker does not trust the test authority, so to it the certificate is still missing.
  expect(await domain()).toMatchObject({ connectedAt: expect.any(Date), problem: expect.stringContaining('getting a certificate') });

  const plain = await run('curl', ['-s', '-o', '-', '-D', '-', '-H', `Host: ${app}`, 'http://127.0.0.1:18080/x?y=1']);
  expect(plain.stdout).toMatch(/^HTTP\/1.1 30[18]/);
  expect(plain.stdout).toContain(`Location: https://${app}/x?y=1`);

  await allowEmail(db, EMAIL);
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: 'https://levi.example.test', onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email: EMAIL, callbackURL: '/' }, headers: new Headers() });
  const signedIn = await secure('levi.example.test', link.replace('https://levi.example.test', ''));
  const cookie = String(signedIn.headers['set-cookie']);
  for (const part of ['__Secure-', 'Secure', 'HttpOnly', 'SameSite=Lax']) expect(cookie).toContain(part);

  if (!dumps().some((f) => !before.has(f))) throw new Error('The first test should have left a backup');
  await waitFor('the server check', async () => (await docker('logs', '--tail', '20', 'levi-worker-1')).includes('Worker ready'));
  expect((await listAlerts(db)).filter((a) => a.id === 'backup')).toEqual([]);
  await normal();
  expect(await hello()).toBe('a static file\n');
});

it('runs the build service only while it is needed', async () => {
  const service = 'buildx_buildkit_levi0';
  const running = async () => (await docker('inspect', '--format', '{{.State.Running}}', service)) === 'true';
  await up(['infra/compose.dev.yml'], { LEVI_BUILDER_IDLE_SECONDS: '3' });
  await waitFor('the service to stop', async () => !(await running()), 30_000);

  // The build takes much longer than three seconds, and the service has to stay on until the end.
  const seen: boolean[] = [];
  const deployment = deployOk(project);
  await waitFor('the service to start', running, 60_000);
  let done = false;
  void deployment.finally(() => (done = true)).catch(() => undefined);
  while (!done) {
    if (!(await docker('logs', '--since', '5s', 'levi-worker-1')).includes('is ready')) seen.push(await running());
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  const { id } = await deployment;
  expect(seen.slice(0, -5)).not.toContain(false);
  expect(await docker('exec', containerName(id), 'sh', '-c', 'echo $MALLOC_ARENA_MAX')).toBe('2');
  await waitFor('the service to stop again', async () => !(await running()), 30_000);
  expect(await hello()).toBe('a static file\n');
  await normal();
});

it('works behind a tunnel: closed to the outside, and apps know that visitors use HTTPS', async () => {
  // The last copy off the server is too old.
  const mark = path.join(backups, '.offsite');
  mkdirSync(backups, { recursive: true });
  writeFileSync(mark, '');
  utimesSync(mark, new Date('2026-01-02'), new Date('2026-01-02'));
  await push(`${PREFIX}tunnel`, 'next16');
  await deployOk(await newProject('tunnel'));
  const ask = async (port: number, name: string, path: string) =>
    (await run('curl', ['-s', '-m', '10', '-w', ' %{http_code}', '-H', `Host: ${name}`, '-H', 'X-Forwarded-Proto: https', `http://127.0.0.1:${port}${path}`])).stdout;
  const proto = '/api/print?header=x-forwarded-proto';
  // Without a tunnel, a visitor could claim anything.
  expect(await ask(stack.port, `${PREFIX}tunnel.${stack.domain}`, proto)).toBe('http 200');

  await up(['infra/compose.tunnel.yml'], {
    LEVI_DASHBOARD_URL: 'https://levi.example.test',
    LEVI_APPS_DOMAIN: 'example.test',
    LEVI_TRUST_PROXY: 'true',
    LEVI_TUNNEL_PORT: '18880',
  });
  await waitFor('the routes', async () => (await ask(18880, `${PREFIX}tunnel.example.test`, proto)) === 'https 200');
  expect(await ask(18880, 'levi.example.test', '/login')).toMatch(/Sign in to Levi[^]* 200$/);
  expect(await ask(18880, 'other.example.test', '/')).toMatch(/ 404$/);
  const ports = await docker('ps', '--filter', 'label=com.docker.compose.project=levi', '--format', '{{.Ports}}');
  expect([...ports.matchAll(/([\d.:[\]]+)->/g)].map((m) => m[1])).toEqual(['127.0.0.1:18880']);
  // From its log, because the database has no port here.
  const warnings = async () => (await run('docker', ['logs', 'levi-worker-1'])).stderr;
  await waitFor('the warning', async () => (await warnings()).includes('off the server since 2026-01-02'));
  rmSync(mark);
  await normal();
});

it('warns when the disk is nearly full, stops builds, and says when it is solved', async () => {
  const script = `require('http').createServer((q, r) => { let b = ''; q.on('data', (d) => b += d); q.on('end', () => { console.log(b); r.end(); }); }).listen(80)`;
  await docker('run', '-d', '--name', ALERTS, '--network', 'levi_control', 'node:22-bookworm', 'node', '-e', script);
  const sent = () => docker('logs', ALERTS);
  const LEVI_ALERT_URL = `http://${ALERTS}/secret-path`;

  await up(['infra/compose.dev.yml'], { LEVI_ALERT_URL, LEVI_DISK_WARN_PERCENT: '1', LEVI_DISK_STOP_PERCENT: '1' });
  await waitFor('the alert', async () => (await sent()).includes('New builds are stopped'), 200_000);
  expect((await listAlerts(db)).map((a) => a.id)).toEqual(['disk']);
  const refused = await deploy(project);
  expect([refused.state, refused.error]).toEqual(['failed', expect.stringContaining('Make room')]);
  expect(await hello()).toBe('a static file\n');

  await up(['infra/compose.dev.yml'], { LEVI_ALERT_URL });
  await waitFor('the all-clear', async () => (await sent()).includes('solved'));
  expect(await listAlerts(db)).toEqual([]);
  // The warning, the build that it stopped, and the all-clear.
  expect((await sent()).split('\n').length).toBe(3);
  expect(await sent()).toContain(`a new version of ${PREFIX}server failed`);
  expect(await docker('logs', 'levi-worker-1')).not.toContain('secret-path');
});
