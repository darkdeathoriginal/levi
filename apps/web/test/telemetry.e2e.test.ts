import { createAuth } from '@levi/auth';
import { containerName, productionHost } from '@levi/core';
import { allowEmail, revokeEmail, users } from '@levi/db';
import { eq } from 'drizzle-orm';
import { setTimeout as sleep } from 'node:timers/promises';
import { type Browser, chromium, type Page } from 'playwright-core';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { db, deleteTestProjects, deployOk, docker, get, newProject, pool, PREFIX, push, stack, waitFor, WORKER } from '../../worker/test/stack.ts';

const EMAIL = 'e2e-telemetry@levi.invalid';
const slug = `${PREFIX}telemetry`;
const host = productionHost(slug, stack.domain);
const projectUrl = `${stack.dashboardUrl}/projects/${slug}`;
const apiUrl = `${stack.dashboardUrl}/api/projects/${slug}/logs`;

let browser: Browser;
let page: Page;
let projectId: string;
let deploymentId: string;

const print = (text: string, extra = '') => get(host, `/api/print?text=${encodeURIComponent(text)}${extra}`);
const lines = () => page.getByRole('list', { name: 'Log lines' });
const line = (text: string) => lines().getByRole('listitem').filter({ hasText: text });
async function find(search: string): Promise<{ message: string; stream: string; time: string }[]> {
  const response = await page.request.get(`${apiUrl}?${new URLSearchParams({ search })}`);
  return response.ok() ? (await response.json()).lines : [];
}
const tile = (name: string) => page.locator('dl > div').filter({ hasText: name }).locator('dd');
/** Asks a store directly, from inside, where it can be reached. */
const askStore = (url: string, query: string) =>
  docker('exec', WORKER, 'node', '-e', `fetch(${JSON.stringify(url)},{method:'POST',body:new URLSearchParams({query:${JSON.stringify(query)}})}).then(r=>r.text()).then(t=>process.stdout.write(t))`);

beforeAll(async () => {
  await deleteTestProjects();
  await push(slug, 'next16');
  const project = await newProject('telemetry');
  projectId = project.id;
  deploymentId = (await deployOk(project)).id;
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

it('shows an error of a deployed app within seconds', async () => {
  await page.goto(`${projectUrl}/logs`);
  await page.getByText('following new ones').waitFor();
  const text = 'Boom 4711 "quoted" <b>$x</b> ünï';
  const start = Date.now();
  expect((await print(text, '&throw')).status).toBe(500);
  await line(text).first().waitFor({ timeout: 10_000 });
  const seconds = (Date.now() - start) / 1000;
  console.log(`visible after ${seconds.toFixed(1)} seconds`);
  expect(seconds).toBeLessThan(8);
  expect(await line(text).first().getByText('Error output:').count()).toBe(1);
});

it('searches in any case, and filters by error output and deployment', async () => {
  await print('An ordinary Message');
  await line('An ordinary Message').waitFor();
  const search = page.getByRole('searchbox', { name: 'Search the logs' });
  await search.fill('ORDINARY mess');
  await waitFor('one line', async () => (await lines().getByRole('listitem').count()) === 1);
  expect(page.url()).toContain('search=ORDINARY+mess');
  // New lines have to match as well.
  await print('something else');
  await print('ordinary message two');
  await line('ordinary message two').waitFor();
  expect(await line('something else').count()).toBe(0);

  await page.reload();
  await line('ordinary message two').waitFor();
  await page.getByLabel('Errors only').check();
  await page.getByText('Nothing matches.').waitFor();
  await search.fill('$x</b>');
  await line('Boom 4711').first().waitFor();
  await search.fill('" | delete');
  await page.getByText('Nothing matches.').waitFor();

  await page.goto(`${projectUrl}/logs?deployment=${deploymentId}`);
  await line('ordinary message two').waitFor();
  await page.goto(`${projectUrl}/logs?deployment=zzzzzzzz`);
  await page.getByText('Nothing matches.').waitFor();
});

it('stores every line once, while the worker and the log store restart', async () => {
  const total = 80;
  const restarts = sleep(1_500).then(async () => {
    await docker('restart', '--time', '2', 'levi-logs-1');
    await docker('kill', WORKER);
    await docker('start', WORKER);
  });
  for (let i = 1; i <= total; i++) {
    await print(`steady ${i}.`);
    await sleep(120);
  }
  await restarts;
  const found = await waitFor('every line', async () => {
    const result = await find('steady');
    return result.length >= total && result;
  }, 90_000);
  await sleep(3_000);
  expect((await find('steady')).map((l) => l.message)).toEqual(Array.from({ length: total }, (_, i) => `steady ${i + 1}.`));
  expect(found.map((l) => l.time)).toEqual(found.map((l) => l.time).sort());
});

it('handles a burst, and loads older lines', async () => {
  const count = () => lines().getByRole('listitem').filter({ hasText: /burst \d+\./ }).count();
  // Someone is watching while 3000 lines arrive at once.
  await page.goto(`${projectUrl}/logs?search=burst`);
  await page.getByText('following new ones').waitFor();
  await print('burst', '&times=3000');
  await line('burst 3000.').waitFor();
  await waitFor('the whole burst', async () => (await count()) === 3000);

  // Someone else opens the page afterwards: first the newest lines, then older ones on request.
  await page.reload();
  await page.getByText('following new ones').waitFor();
  await sleep(2_500);
  expect(await count()).toBe(200);
  await page.getByRole('button', { name: 'Load older lines' }).click();
  await waitFor('older lines', async () => (await count()) === 400);
  expect(await line('burst 2601.').count()).toBe(1);
});

it('keeps the stores and the counters away from apps and strangers', async () => {
  const strangers = await browser.newContext();
  expect((await strangers.request.get(apiUrl)).status()).toBe(401);
  expect((await strangers.request.get(`${apiUrl}/live`)).status()).toBe(401);
  await strangers.close();
  expect((await page.request.get(`${stack.dashboardUrl}/api/projects/nothing/logs`)).status()).toBe(404);

  const fromApp = (url: string) =>
    docker('exec', containerName(deploymentId), 'node', '-e', `fetch('${url}',{signal:AbortSignal.timeout(3000)}).then(async r=>console.log(r.status,(await r.text()).slice(0,200)),()=>console.log('closed'))`);
  expect(await fromApp('http://logs:9428/health')).toBe('closed');
  expect(await fromApp('http://metrics:8428/health')).toBe('closed');
  expect(await fromApp('http://levi-traefik-1:80/metrics')).toMatch(/^404/); // the check itself works
  expect(await fromApp('http://levi-traefik-1:8082/metrics')).toBe('closed');
});

it('draws traffic, errors, response times, processor and memory', async () => {
  // Counters need a first reading before the traffic, to have something to compare with.
  await get(host, '/api/hello');
  await sleep(17_000);
  for (let round = 0; round < 10; round++) {
    await Promise.all(Array.from({ length: 18 }, () => get(host, '/api/hello')));
    await Promise.all([print('no', '&throw'), get(host, '/api/hello?wait=700')]);
  }
  await sleep(32_000);
  await page.goto(`${projectUrl}/metrics?deployment=${deploymentId}`);
  const requests = Number((await tile('Requests').innerText()).replace(/\D/g, ''));
  expect(requests).toBeGreaterThan(190);
  const errors = Number.parseFloat(await tile('Server errors').innerText());
  expect(errors).toBeGreaterThan(0.1);
  expect(errors).toBeLessThan(10);
  expect(await tile('95% answered within').innerText()).toMatch(/\d+ ?ms/);
  const memory = Number.parseInt(await tile('Memory now').innerText(), 10);
  expect(memory).toBeGreaterThan(15);
  expect(memory).toBeLessThan(512);

  for (const name of ['Requests per minute', 'Server errors', 'Response time', 'Processor', 'Memory']) {
    const chart = page.getByRole('region', { name });
    const plot = chart.getByRole('img');
    expect(await plot.getAttribute('aria-label'), name).toContain('highest value');
    await plot.focus();
    await page.keyboard.press('ArrowLeft');
    await chart.getByRole('status').waitFor();
    await chart.getByText('Show as a table').click();
    expect(await chart.getByRole('row').count(), name).toBe(122);
    await chart.getByText('Show as a table').click();
  }
  await page.goto(`${projectUrl}/metrics?range=7d`);
  await page.getByRole('link', { name: 'Last 7 days' }).and(page.locator('[aria-current=page]')).waitFor();
});

it('shows all projects together, and what each of them adds', async () => {
  await newProject('telemetry-idle');
  await page.goto(stack.dashboardUrl);
  await page.getByRole('navigation', { name: 'All projects' }).getByRole('link', { name: 'Metrics' }).click();
  await page.getByRole('heading', { name: 'By project' }).waitFor();
  const cells = async (name: string) => page.getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) }).getByRole('cell').allInnerTexts();
  const [requests, errors, p95, cpu, memory] = await cells(slug);
  expect(Number(requests!.replace(/\D/g, ''))).toBeGreaterThan(190);
  expect(Number((await tile('Requests').innerText()).replace(/\D/g, ''))).toBeGreaterThanOrEqual(Number(requests!.replace(/\D/g, '')));
  expect(errors).toMatch(/^(<0\.1|\d+(\.\d)?)%$/);
  expect(p95).toMatch(/^\d+ ms$/);
  expect(cpu).toMatch(/^(<0\.1|\d+(\.\d)?)%$/);
  expect(memory).toMatch(/^\d+ MB$/);
  expect(await cells(`${PREFIX}telemetry-idle`)).toEqual(['0', '–', '–', '–', '–']);
  for (const name of ['Requests per minute', 'Server errors', 'Response time', 'Processor', 'Memory']) {
    expect(await page.getByRole('region', { name }).getByRole('img').getAttribute('aria-label'), name).toContain('highest value');
  }

  await page.getByRole('link', { name: 'Last 24 hours' }).click();
  await page.waitForURL(/range=24h/);
  await page.getByRole('columnheader', { name: 'Memory now' }).getByRole('link').click();
  await page.locator('th[aria-sort=descending]').filter({ hasText: 'Memory now' }).waitFor();
  expect(page.url()).toContain('range=24h');
  await page.getByRole('rowheader', { name: slug, exact: true }).getByRole('link').click();
  await page.waitForURL(`${projectUrl}/metrics?range=24h`);

  const strangers = await (await browser.newContext()).newPage();
  await strangers.goto(`${stack.dashboardUrl}/metrics`);
  expect(new URL(strangers.url()).pathname).toBe('/login');
  await strangers.context().close();
});

it('fits on a phone', async () => {
  await page.setViewportSize({ width: 375, height: 700 });
  for (const url of [`${projectUrl}/logs`, `${projectUrl}/metrics`, `${stack.dashboardUrl}/metrics`]) {
    await page.goto(url);
    await page.waitForTimeout(500);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow, url).toBe(0);
  }
});

it('deletes the logs and metrics of a project with it', async () => {
  const logs = () => askStore('http://logs:9428/select/logsql/query', `{project="${projectId}"} | limit 1`);
  const series = () => askStore('http://metrics:8428/api/v1/query', `last_over_time({project="${projectId}"}[1d])`);
  expect(await logs()).toContain(projectId);
  expect(await series()).toContain(projectId);
  await deleteTestProjects();
  await waitFor('the logs to go', async () => (await logs()) === '');
  await waitFor('the metrics to go', async () => !(await series()).includes(projectId));
});
