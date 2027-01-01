import { createAuth } from '@levi/auth';
import { branchHost, containerName, deploymentHost, PREVIEW_COOKIE, productionHost, UNLOCK_PATH } from '@levi/core';
import { allowEmail, type Deployment, findDeployment, findProject, type Project, revokeEmail, setPreviewPassword, updateDeployment, users } from '@levi/db';
import { eq } from 'drizzle-orm';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import { createRequire } from 'node:module';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, docker, get, newProject, pool, PREFIX, push, type Reply, stack, waitFor } from '../../worker/test/stack.ts';

const EMAIL = 'e2e-previews@levi.invalid';
const PASSWORD = 'open sesame';
const slug = `${PREFIX}locked`;
const live = productionHost(slug, stack.domain);
const preview = branchHost(slug, 'feature', stack.domain);
const settingsUrl = `${stack.dashboardUrl}/projects/${slug}/settings`;

let browser: Browser;
let page: Page;
let project: Project;
let production: Deployment;
let feature: Deployment;

interface Question {
  method?: string;
  path?: string;
  headers?: Record<string, string>;
  body?: string;
}

/** Like `get`, but with everything that a visitor can send. An accepted WebSocket counts as status 101. */
function ask(host: string, { method = 'GET', path = '/', headers = {}, body = '' }: Question = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const length = body ? { 'content-length': String(Buffer.byteLength(body)), 'content-type': 'application/x-www-form-urlencoded' } : {};
    const request = http.request({ host: '127.0.0.1', port: stack.port, method, path, headers: { host, ...length, ...headers }, agent: false }, (response) => {
      let text = '';
      response.setEncoding('utf8');
      response.on('data', (part: string) => (text += part));
      response.on('error', reject);
      response.on('end', () => resolve({ status: response.statusCode!, headers: response.headers, body: text }));
    });
    request.on('upgrade', (response, socket) => {
      socket.destroy();
      resolve({ status: response.statusCode!, headers: response.headers, body: '' });
    });
    request.setTimeout(30_000, () => request.destroy(new Error('No answer within 30 seconds')));
    request.on('error', reject);
    request.end(body);
  });
}

const unlock = (host: string, password: string, visitor: string, more: Record<string, string> = {}) =>
  ask(host, {
    method: 'POST',
    path: UNLOCK_PATH,
    headers: { 'cf-connecting-ip': visitor },
    body: new URLSearchParams({ project: slug, next: '/', password, ...more }).toString(),
  });

const cookieOf = (reply: Reply) => reply.headers['set-cookie']![0]!.split(';')[0]!;
const isApp = (reply: Reply) => reply.status === 200 && JSON.parse(reply.body).prepared === 'prepared';
const socket = { connection: 'Upgrade', upgrade: 'websocket', 'sec-websocket-version': '13', 'sec-websocket-key': Buffer.alloc(16).toString('base64') };

beforeAll(async () => {
  await deleteTestProjects();
  await push(slug, 'node-server');
  await push(slug, 'node-server', 'feature');
  project = await newProject('locked');
  production = await deployOk(project);
  feature = await deployOk(project, 'feature');
  await allowEmail(db, EMAIL);
  let link = '';
  const auth = createAuth({ db, masterKey: stack.key, baseUrl: stack.dashboardUrl, onSignInLink: (url) => (link = url) });
  await auth.api.signInMagicLink({ body: { email: EMAIL, callbackURL: '/' }, headers: new Headers() });
  browser = await chromium.launch({ channel: 'chrome' });
  page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  page.setDefaultTimeout(20_000);
  await page.goto(link);
});

afterAll(async () => {
  await browser?.close();
  await revokeEmail(db, EMAIL);
  await db.delete(users).where(eq(users.email, EMAIL));
  await deleteTestProjects();
  await pool.end();
});

it('is turned on in the settings, and only locks the previews', async () => {
  expect(isApp(await get(preview))).toBe(true);
  await page.goto(settingsUrl);
  const field = page.getByRole('region', { name: 'Preview password' }).getByLabel('Password', { exact: false });
  await field.fill('short');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByText('The password must have 8 to 200 characters').waitFor();
  expect(await field.inputValue()).toBe('short');
  await field.fill(PASSWORD);
  await page.getByRole('button', { name: 'Turn on' }).click();
  await page.getByText('Previews need a password').waitFor();
  expect((await findProject(db, slug))!.previewPassword).not.toContain(PASSWORD);
  expect(await page.content()).not.toContain(PASSWORD);

  await waitFor('the lock', async () => (await get(preview)).status === 401);
  for (const host of [preview, branchHost(slug, 'main', stack.domain), deploymentHost(slug, production.id, stack.domain), deploymentHost(slug, feature.id, stack.domain)]) {
    const reply = await get(host, '/some/file.js?x=1');
    expect(reply.status, host).toBe(401);
    expect(reply.headers).toMatchObject({ 'cache-control': 'no-store', 'cdn-cache-control': 'no-store', 'x-robots-tag': 'noindex' });
    expect(reply.body).toContain('This preview needs a password');
    expect(reply.body).not.toContain('prepared');
  }
  expect((await ask(preview, { headers: socket })).status).toBe(401);
  expect((await ask(preview, { method: 'POST', body: 'a=b' })).status).toBe(401);
  // The live version, and what the dashboard serves at every address.
  expect(isApp(await get(live))).toBe(true);
  expect((await ask(live, { headers: socket })).status).toBe(101);
  expect((await get(live)).headers['cdn-cache-control']).toBeUndefined();
  expect((await get(preview, '/_levi/script.js')).status).toBe(200);
});

it('lets a visitor in who knows the password, to the page they wanted', async () => {
  const visitor = await browser.newContext({ extraHTTPHeaders: { 'cf-connecting-ip': '198.51.100.1' } });
  const tab = await visitor.newPage();
  const address = `http://${preview}:${stack.port}/list?page=2&q=%22%3Cb%3E`;
  await tab.goto(address);
  await tab.getByLabel('Password').fill('open says me');
  await tab.getByRole('button', { name: 'Open preview' }).click();
  await tab.getByText('This password is wrong.').waitFor();
  await tab.getByLabel('Password').fill(PASSWORD);
  await tab.getByLabel('Password').press('Enter');
  await tab.getByText('prepared').waitFor();
  expect(tab.url()).toBe(address);
  const [cookie] = await visitor.cookies();
  expect(cookie).toMatchObject({ name: PREVIEW_COOKIE, httpOnly: true, sameSite: 'Lax', domain: preview });
  await tab.reload();
  await tab.getByText('prepared').waitFor();
  await visitor.close();
});

it('opens one address with one pass, for all kinds of requests', async () => {
  const entered = await unlock(preview, PASSWORD, '198.51.100.2');
  expect(entered).toMatchObject({ status: 303, headers: { location: '/' } });
  const cookie = cookieOf(entered);
  expect(isApp(await ask(preview, { headers: { cookie: `theme=dark; ${cookie}` } }))).toBe(true);
  expect((await ask(preview, { method: 'POST', body: 'a=b', headers: { cookie } })).status).toBe(200);
  expect((await ask(preview, { headers: { ...socket, cookie } })).status).toBe(101);
  expect((await ask(preview, { headers: { cookie } })).headers['cdn-cache-control']).toBe('no-store');
  // An app's own sign-in uses this header, so it must not matter here.
  expect((await ask(preview, { headers: { cookie, authorization: 'Bearer its-own' } })).status).toBe(200);
  const other = deploymentHost(slug, feature.id, stack.domain);
  expect((await ask(other, { headers: { cookie } })).status).toBe(401);
  // Saying to come from the unlocked address does not help.
  expect((await ask(other, { headers: { cookie, 'x-forwarded-host': preview } })).status).toBe(401);
});

it('never leads to another site', async () => {
  for (const next of ['https://evil.test/', '//evil.test', '/.//evil.test', '/\\evil.test']) {
    expect((await unlock(preview, PASSWORD, '198.51.100.3', { next })).headers.location, next).toBe('/');
  }
  expect((await get(preview, UNLOCK_PATH)).headers.location).toBe('/');
});

it('stops someone who guesses', async () => {
  const guesses = [];
  for (let i = 0; i < 12; i++) guesses.push((await unlock(preview, `guess number ${i}`, '198.51.100.4')).status);
  expect(guesses.slice(0, 9)).toEqual(Array(9).fill(401));
  // A new minute may have begun in between.
  expect(guesses.filter((status) => status === 429).length).toBeGreaterThan(0);
  expect((await unlock(preview, PASSWORD, '198.51.100.5')).status).toBe(303);
});

it('does not take the password of another project', async () => {
  const other = await newProject('locked-other');
  await setPreviewPassword(db, other.id, 'my own password');
  const entered = await unlock(preview, 'my own password', '198.51.100.6', { project: other.slug });
  expect(entered.status).toBe(303);
  expect((await ask(preview, { headers: { cookie: cookieOf(entered) } })).status).toBe(401);
});

it('fits on a phone, and has no accessibility problems that can be found by a program', async () => {
  const axe = await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  // The password page allows no scripts at all, so the check has to get around that.
  const context = await browser.newContext({ bypassCSP: true, viewport: { width: 320, height: 640 } });
  const tab = await context.newPage();
  for (const colorScheme of ['light', 'dark'] as const) {
    for (const [target, url] of [[tab, `http://${preview}:${stack.port}/`], [page, settingsUrl]] as const) {
      await target.emulateMedia({ colorScheme });
      await target.goto(url);
      await target.getByRole('button', { name: /^(Open preview|Change password)$/ }).waitFor();
      await target.evaluate(axe);
      const problems = await target.evaluate(async () => {
        const result = await (window as unknown as { axe: { run(): Promise<{ violations: { id: string }[] }> } }).axe.run();
        return result.violations.map((v) => v.id);
      });
      expect(problems, `${colorScheme} ${url}`).toEqual([]);
    }
    expect(await tab.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
  await context.close();
});

it('stays locked while the dashboard is away, and the live version stays up', async () => {
  const cookie = cookieOf(await unlock(preview, PASSWORD, '198.51.100.7'));
  await docker('stop', 'levi-web-1');
  try {
    expect((await ask(preview, { headers: { cookie } })).status).toBeGreaterThanOrEqual(500);
    expect(isApp(await get(live))).toBe(true);
  } finally {
    await docker('start', 'levi-web-1');
  }
  await waitFor('the dashboard', async () => (await ask(preview, { headers: { cookie } })).status === 200);
});

it('asks everyone again after a change, and nobody once it is turned off', async () => {
  const cookie = cookieOf(await unlock(preview, PASSWORD, '198.51.100.8'));
  await page.goto(settingsUrl);
  await page.getByLabel('New password').fill('another password');
  await page.getByRole('button', { name: 'Change password' }).click();
  await page.getByText('Everyone has to enter this password now').waitFor();
  expect((await ask(preview, { headers: { cookie } })).status).toBe(401);
  expect((await unlock(preview, PASSWORD, '198.51.100.8')).status).toBe(401);
  expect((await unlock(preview, 'another password', '198.51.100.8')).status).toBe(303);

  await page.getByRole('button', { name: 'Turn off the preview password' }).click();
  await page.getByRole('button', { name: 'Turn on' }).waitFor();
  expect(await page.getByText('Everyone has to enter this password now').count()).toBe(0);
  expect((await get(preview)).status).toBe(200);
  await waitFor('the proxy to stop asking', async () => (await get(preview)).headers['cdn-cache-control'] === undefined);
  expect((await findProject(db, slug))!.previewPassword).toBeNull();
});

it('shows what is paused, starts it, and keeps what may be paused', async () => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(settingsUrl);
  const region = page.getByRole('region', { name: 'Pause when nobody uses it' });
  expect(await region.getByLabel('Pause').inputValue()).toBe('previews');
  await region.getByLabel('Pause').selectOption('Previews and the live version');
  await region.getByRole('button', { name: 'Save' }).click();
  await region.getByText('Saved').waitFor();
  expect((await findProject(db, slug))!.pause).toBe('all');
  await page.reload();
  expect(await region.getByLabel('Pause').inputValue()).toBe('all');

  // As the worker does it after half an hour.
  for (const d of [production, feature]) {
    await docker('stop', containerName(d.id));
    await updateDeployment(db, d.id, { pausedAt: new Date() });
  }
  for (const [path, d] of [[`/projects/${slug}`, production], [`/projects/${slug}/deployments/${feature.id}`, feature]] as const) {
    await page.goto(stack.dashboardUrl + path);
    await page.getByText('because nobody used it').waitFor();
    if (process.env.LEVI_TEST_SHOTS) await page.screenshot({ path: `${process.env.LEVI_TEST_SHOTS}/paused-${d.branch}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Start now' }).click();
    await page.getByText('because nobody used it').waitFor({ state: 'detached', timeout: 60_000 });
    expect((await findDeployment(db, d.id))!.pausedAt).toBeNull();
    expect(await docker('inspect', '--format', '{{.State.Running}}', containerName(d.id))).toBe('true');
  }
  expect(isApp(await get(live))).toBe(true);
});
